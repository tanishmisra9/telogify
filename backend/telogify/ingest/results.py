"""Session results / finishing order ingest.

For race and sprint sessions FastF1's results `Time` column is the gap to the leader
for on-lead-lap finishers. Lapped drivers carry `Status` = "Lapped"; their `Time` is NOT a
gap to the leader (it is how long after the winner took the flag that car crossed the line,
measured on 2026 rounds 1, 5, 9 and 14 against the lap-end timestamps), so `gap_to_leader`
stays empty for them (agent tools read it). Their real gap to the leader comes from the
lap-end timestamps instead: the car's clock at the end of its last lap minus the leader's
clock at the end of that same lap (`lapped_gap`, stored as `lapped_gap_s`). Use the `Laps`
column vs the winner's lap count for "+N Lap(s)".
`compute_gap` is pure and tested.
"""

from dataclasses import dataclass

import pandas as pd
from fastf1.exceptions import DataNotLoadedError
from sqlmodel import Session as DBSession
from sqlmodel import delete, select

from telogify.compounds import is_known_compound
from telogify.ingest.loader import WeekendData
from telogify.models import Session, SessionResult

_RACE_LIKE = {"Race", "Sprint"}
_QUALI_LIKE = {"Qualifying", "Sprint Qualifying", "Sprint Shootout"}


def requires_complete_results(session_name: str) -> bool:
    """Whether ingest must wait for a complete results table before storing this session.
    Race-like only: quali-like results derive from laps FastF1 loads itself (the results service
    has no Sprint Qualifying), so a results-only probe can't vouch for them."""
    return session_name in _RACE_LIKE


def race_results_complete(res: pd.DataFrame | None) -> bool:
    """Whether a race-like `session.results` carries what the finishing order needs.

    FastF1 builds results from F1-API driver info (identity only) and an Ergast-compatible
    results service (Position/Time/Laps/Status); when that service is empty or failing, the
    failure is swallowed and the table silently degrades to driver info with NaN
    Time/Laps/Status and positions that ignore post-race classification. Complete means: the
    P1 row has its total race `Time`, and at least half the rows carry a non-empty `Status`
    (the degraded table has none; a few blanks in a complete one are tolerated so a single
    odd row can't block ingest forever)."""
    if res is None or len(res) == 0:
        return False
    if not {"Position", "Time", "Status"} <= set(res.columns):
        return False
    winner = res[res["Position"] == 1]
    if len(winner) == 0 or pd.isna(winner.iloc[0]["Time"]):
        return False
    status = res["Status"].fillna("").astype(str).str.strip()
    return bool((status != "").mean() >= 0.5)


@dataclass
class ResultRow:
    position: int | None
    driver: str
    constructor: str | None
    gap_to_leader: float | None
    total_time_s: float | None
    laps: float | None
    status: str | None
    q1_time_s: float | None = None
    q2_time_s: float | None = None
    q3_time_s: float | None = None
    grid: int | None = None
    lapped_gap_s: float | None = None


# Championship points by finishing position for a race. The fastest-lap point was
# removed for 2025+, so for the seasons this app targets points are a pure function
# of position. (Sprints use a different scale, but this table serves the race panel.)
_RACE_POINTS = {1: 25, 2: 18, 3: 15, 4: 12, 5: 10, 6: 8, 7: 6, 8: 4, 9: 2, 10: 1}
_SPRINT_POINTS = {1: 8, 2: 7, 3: 6, 4: 5, 5: 4, 6: 3, 7: 2, 8: 1}

_COMPOUND_LETTER = {"SOFT": "S", "MEDIUM": "M", "HARD": "H", "INTERMEDIATE": "I", "WET": "W"}


def race_points(position: int | None) -> int:
    return _RACE_POINTS.get(position, 0) if position else 0


def sprint_points(position: int | None) -> int:
    return _SPRINT_POINTS.get(position, 0) if position else 0


def points_for_session(session_type: str, position: int | None) -> int:
    """Championship points for a finishing position. Sprint uses the 8-deep scale; every other
    session type uses the grand-prix table. Callers should only pass race or sprint sessions."""
    if session_type == "SPRINT":
        return sprint_points(position)
    return race_points(position)


def compound_letter(compound: str | None) -> str:
    if not compound:
        return "?"
    return _COMPOUND_LETTER.get(compound.upper(), compound[:1].upper())


def strategy_string(compounds: list[str | None]) -> str:
    """Compound sequence as letters, e.g. ['MEDIUM','HARD','MEDIUM'] -> 'M-H-M'. Stints with
    no known compound are left out (see is_known_compound)."""
    return "-".join(compound_letter(c) for c in compounds if is_known_compound(c))


def format_total_time(seconds: float | None) -> str | None:
    """Winner's total race time as H:MM:SS.mmm (hours dropped when zero)."""
    if seconds is None:
        return None
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    secs = seconds % 60
    if hours:
        return f"{hours}:{minutes:02d}:{secs:06.3f}"
    return f"{minutes}:{secs:06.3f}"


def is_lapped(
    status: str | None,
    laps: float | None,
    leader_laps: float | None,
) -> bool:
    if status == "Lapped":
        return True
    if laps is not None and leader_laps is not None and laps < leader_laps:
        return True
    return False


def laps_down(laps: float | None, leader_laps: float | None) -> int | None:
    if laps is None or leader_laps is None:
        return None
    down = int(round(leader_laps - laps))
    return down if down > 0 else None


def format_gap_label(
    position: int | None,
    gap_to_leader: float | None,
    laps: float | None,
    leader_laps: float | None,
    status: str | None,
) -> str:
    """Human-readable gap for the results table and agent tools."""
    if position == 1:
        return "leader"

    status = (status or "").strip()
    sl = status.lower()
    if sl == "retired":
        return "DNF"
    if sl == "did not start":
        return "DNS"

    if is_lapped(status, laps, leader_laps):
        down = laps_down(laps, leader_laps)
        if down == 1:
            return "+1 Lap"
        if down and down > 1:
            return f"+{down} Laps"
        return "+1 Lap"

    if gap_to_leader is not None:
        return f"+{gap_to_leader:.1f}s"

    return status


def classified_gap(
    position: int | None,
    gap_to_leader: float | None,
    laps: float | None,
    leader_laps: float | None,
    status: str | None,
) -> float | None:
    """Seconds behind the leader for a car that finished on the lead lap with a real time, else None.
    An allow-list on purpose: only a classified finisher (status "Finished", or empty on a degraded round) can have
    seconds; lapped, retired, did-not-start, disqualified or any other status cannot, and a stored gap on one is not trusted."""
    if position == 1:
        return 0.0
    if (status or "").strip().lower() not in ("", "finished"):
        return None
    if is_lapped(status, laps, leader_laps):
        return None
    return gap_to_leader


def finishing_intervals(gaps: list[float | None]) -> list[float | None]:
    """Gap to the car directly ahead, from `classified_gap` per row in finishing order. Only known when this
    car AND the one immediately ahead both have a lead-lap gap: across a lapped or retired car the interval is
    unknowable, never bridged to the next one up. The leader has no car ahead. A negative difference (a stale or
    penalty-adjusted time that disagrees with the classified order) is not a gap either: None, never a figure that
    contradicts the order."""
    out: list[float | None] = []
    for i, g in enumerate(gaps):
        d = None if i == 0 or g is None or gaps[i - 1] is None else g - gaps[i - 1]
        out.append(d if d is not None and d >= 0 else None)
    return out


def compute_gap(
    position: int | None,
    time_s: float | None,
    is_race: bool,
    *,
    status: str | None = None,
    laps: float | None = None,
    leader_laps: float | None = None,
) -> float | None:
    if not is_race:
        return None
    if position == 1:
        return 0.0
    if is_lapped(status, laps, leader_laps):
        return None
    if time_s is None:
        return None
    return float(time_s)


def lap_clock(session) -> dict[tuple[str, int], float]:
    """(driver, lap number) -> session clock seconds at the end of that lap, from FastF1's lap table. Empty when the table
    is missing or lacks the columns (a fake or degraded session): every caller then gets None, never a guess."""
    try:
        laps = getattr(session, "laps", None)
    except DataNotLoadedError:  # a results-only load: no lap table, so no clock
        return {}
    if laps is None or not {"Driver", "LapNumber", "Time"} <= set(getattr(laps, "columns", [])):
        return {}
    out: dict[tuple[str, int], float] = {}
    for d, n, t in zip(laps["Driver"], laps["LapNumber"], laps["Time"]):
        if pd.notna(t) and pd.notna(n):
            out[(str(d), int(n))] = t.total_seconds()
    return out


# FastF1's own `Time` for a lapped row is the car's delay at the flag, and the lap table must reproduce it. Official time
# only ever exceeds the on-track clock by a post-race time penalty (2026: exactly +5.000 s or +10.000 s, once +8.436 s), so a
# difference below -_FLAG_TOLERANCE_S, or above _MAX_PENALTY_S, means a truncated or renumbered table (2026 R9: the clock put a
# car 121 s AHEAD of the leader's flag): no gap is published rather than a plausible wrong one. Heuristics measured on 2026 only.
_FLAG_TOLERANCE_S = 1.0
_MAX_PENALTY_S = 30.0


def lapped_gap(
    clock: dict[tuple[str, int], float],
    driver: str | None,
    leader: str | None,
    laps: float | None,
    is_race: bool,
    *,
    status: str | None = None,
    leader_laps: float | None = None,
    flag_delay_s: float | None = None,
) -> float | None:
    """Seconds behind the leader for a LAPPED car: its clock at the end of its last lap minus the leader's clock at the end of
    that same lap. Only status "Lapped"; None when either lap is missing (never bridged or guessed) or the result is negative.
    Cross-check: when the results carry the car's delay at the flag (`flag_delay_s`, FastF1's `Time`), the lap table must agree
    with it (the car's last lap minus the leader's last lap) up to a time penalty, else None. The figure is the on-track clock,
    so a penalised car can sit slightly out of classified order."""
    if not is_race or (status or "").strip().lower() != "lapped" or not driver or not leader or laps is None:
        return None
    n = int(laps)
    car, lead = clock.get((driver, n)), clock.get((leader, n))
    if car is None or lead is None or car < lead:
        return None
    if flag_delay_s is not None:
        lead_end = clock.get((leader, int(leader_laps))) if leader_laps is not None else None
        if lead_end is None or not -_FLAG_TOLERANCE_S <= flag_delay_s - (car - lead_end) <= _MAX_PENALTY_S:
            return None
    return car - lead


def _int(value) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def team_name(value) -> str | None:
    """A team name, or None when the feed has none. OpenF1 sent a stand-in driver's team as missing
    (2026 R19 Mexico, HIR), which reached the DB as the text "None" and ranked a team called "None"
    on Trends; the same text check as `compounds.is_known_compound`. FastF1's own loader casts a lap's missing team to
    that text, and OpenF1-built laps can hold NaN, so every reader of a lap's or a result's team goes through here."""
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    text = str(value).strip()
    return None if text.lower() in ("", "none", "nan", "unknown") else text


def _float(value) -> float | None:
    try:
        if value is None or (isinstance(value, float) and pd.isna(value)):
            return None
        return float(value)
    except (TypeError, ValueError):
        return None


def _grid(value) -> int | None:
    """Official grid slot: 1.. for a slot, 0 for a PIT-LANE start, None when missing or nonsense. 0 is kept on purpose: a
    pit-lane start is not a slot and must not read as one. MEASURED against FastF1 results (2021-2025): 2021-2023 sessions
    encode a pit-lane start as 0 (23 of 23 checked, e.g. Perez Bahrain 2021, Stroll Miami 2022), but 2025 sessions do NOT:
    Bearman (20) and Lawson (18) at Australia 2025 and Lawson (19) at Canada 2025 all started from the pit lane and carry
    the last slots, so there a pit-lane start reads as "Started P20" (still behind everyone, but unlabelled). No 2024-25
    session in the sample has a zero, and no 2026 one has either: PL appears only where the feed says 0."""
    g = _int(value)
    return g if g is not None and g >= 0 else None


def _segment_time_s(row, column: str) -> float | None:
    value = row.get(column)
    if value is None or pd.isna(value):
        return None
    return value.total_seconds()


def extract_results(session) -> list[ResultRow]:
    res = session.results
    is_race = session.name in _RACE_LIKE
    is_quali = session.name in _QUALI_LIKE

    leader_laps: float | None = None
    leader: str | None = None
    if is_race:
        leaders = res[res["Position"] == 1]
        if len(leaders):
            leader_laps = _float(leaders.iloc[0].get("Laps"))
            leader = leaders.iloc[0].get("Abbreviation")
    clock = lap_clock(session) if is_race else {}

    rows: list[ResultRow] = []
    for _, r in res.iterrows():
        pos = _int(r.get("Position"))
        time = r.get("Time")
        time_s = time.total_seconds() if pd.notna(time) else None
        laps = _float(r.get("Laps"))
        status = r.get("Status")
        rows.append(
            ResultRow(
                position=pos,
                driver=r.get("Abbreviation"),
                constructor=team_name(r.get("TeamName")),
                gap_to_leader=compute_gap(
                    pos,
                    time_s,
                    is_race,
                    status=status,
                    laps=laps,
                    leader_laps=leader_laps,
                ),
                # For the winner, FastF1's Time is the total race time (not a gap).
                total_time_s=time_s if (is_race and pos == 1) else None,
                lapped_gap_s=lapped_gap(
                    clock, r.get("Abbreviation"), leader, laps, is_race,
                    status=status, leader_laps=leader_laps, flag_delay_s=time_s,
                ),
                laps=laps,
                status=status,
                q1_time_s=_segment_time_s(r, "Q1") if is_quali else None,
                q2_time_s=_segment_time_s(r, "Q2") if is_quali else None,
                q3_time_s=_segment_time_s(r, "Q3") if is_quali else None,
                # Official grid slot (0 = pit lane), race-like sessions only.
                grid=_grid(r.get("GridPosition")) if is_race else None,
            )
        )
    rows.sort(key=lambda x: (x.position is None, x.position or 0))
    return rows


def store_results(data: WeekendData, db: DBSession) -> None:
    for code, session in data.sessions.items():
        row = db.exec(
            select(Session).where(
                Session.weekend_id == data.weekend.id, Session.session_type == code
            )
        ).first()
        if row is None:
            continue
        db.exec(delete(SessionResult).where(SessionResult.session_id == row.id))
        for r in extract_results(session):
            db.add(
                SessionResult(
                    session_id=row.id,
                    position=r.position,
                    driver=r.driver,
                    constructor=r.constructor,
                    gap_to_leader=r.gap_to_leader,
                    total_time_s=r.total_time_s,
                    laps=r.laps,
                    status=r.status,
                    q1_time_s=r.q1_time_s,
                    q2_time_s=r.q2_time_s,
                    q3_time_s=r.q3_time_s,
                    grid=r.grid,
                    lapped_gap_s=r.lapped_gap_s,
                )
            )
    db.commit()
