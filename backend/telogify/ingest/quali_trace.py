"""Distance-aligned qualifying telemetry traces for "The fight to pole": per driver, from the
fastest valid lap of the LAST segment that driver set one in (Q3 for the top ten), speed/throttle/
delta-to-pole resampled onto one shared distance grid so every driver's trace lines up point-for-point.

Why the final segment, and why no rain filter here (unlike quali_character): the chart is about the
lap that decided pole. 2026 R20 Sao Paulo had a wet Q3, so a dry-laps-only pick dropped every Q3 lap,
compared Russell's dry Q2 86.745 s with a Norris Q2 lap (89.207 s), and never showed the 87.470 s pole
lap. Laps from one segment ran in the same conditions, so they compare with each other. When the
session can't be split into segments, the old dry representative-lap pick is used. Runs for both main
Qualifying ("Q") and Sprint Qualifying ("SQ") -- each stored under its own session_id, so "the
fight to pole" and "the fight to sprint pole" coexist with no collision. Stored per driver,
idempotently, for every driver with a usable lap -- not just the eventual top two -- so a
future compare-any-two (or add-a-driver) UI needs no re-ingest.

Pole is the OFFICIAL qualifying P1 (session.results Position == 1), not "fastest surviving
lap". A driver whose recorded distance is implausibly far from the field (is_distance_plausible)
is excluded entirely, same as an unparseable lap. If that driver is the pole sitter, NO row is
marked is_pole -- the chart must not promote the runner-up to pole (2026 R3 Japan: pole's lap
recorded 5389m against a ~5770m field). The delta trace still needs a reference lap, so it falls
back to the fastest available lap and the API flags that axis for the frontend to relabel.
Ordering into P1/P2/... is the API's job (it joins SessionResult), not stored here.
"""

import logging

import pandas as pd
from sqlmodel import Session as DBSession
from sqlmodel import delete, select

from telogify.analysis.quali_trace import (
    build_distance_grid,
    delta_to_pole_s,
    fraction_aligned_query,
    is_distance_plausible,
    lap_relative_time_s,
    representative_max_distance_m,
    resample_to_grid,
    resolve_pole_reference,
)
from telogify.ingest.loader import WeekendData
from telogify.ingest.quali_character import is_representative_lap, select_representative_laps
from telogify.ingest.results import team_name
from telogify.ingest.segment import get_corners
from telogify.models import QualiTrace, Session

log = logging.getLogger(__name__)


def _official_positions(session) -> dict[str, int]:
    """{driver code: classified qualifying position} from session.results, empty if unavailable."""
    results = getattr(session, "results", None)
    if results is None or len(results) == 0:
        return {}
    out: dict[str, int] = {}
    for _, r in results.iterrows():
        code, pos = r.get("Abbreviation"), r.get("Position")
        if code is None or pd.isna(pos):
            continue
        out[str(code)] = int(pos)
    return out


def qualifying_segments(session) -> list:
    """The session's non-empty qualifying segments in order, or [] when FastF1 can't split it."""
    try:
        return [s for s in session.laps.split_qualifying_sessions() if s is not None and len(s) > 0]
    except Exception:
        return []


def select_final_segment_laps(session) -> "pd.DataFrame":
    """Each driver's valid laps (accurate, not deleted, not an in/out lap) from the last qualifying
    segment in which they set one. The official pole sitter only counts in the final segment: an
    earlier lap is not the pole lap, so they are left out and the chart says their telemetry is
    missing. Falls back to `select_representative_laps` when the session can't be split."""
    segments = qualifying_segments(session)
    if not segments:
        # No segment split (an OpenF1-built session has no session_status): the plain pick, which drops rain laps, so a
        # wet final segment compares earlier laps. Logged so a refresh that hit this is visible.
        log.warning("quali traces: no qualifying segments, fell back to representative laps (rain laps excluded)")
        return select_representative_laps(session)

    def valid(laps: "pd.DataFrame") -> "pd.DataFrame":
        keep = [
            pd.notna(lap.get("LapTime"))
            and is_representative_lap(
                is_accurate=bool(lap.get("IsAccurate", False)),
                deleted=bool(lap.get("Deleted", False)),
                in_out_lap=bool(pd.notna(lap.get("PitInTime")) or pd.notna(lap.get("PitOutTime"))),
                rainfall=False,
            )
            for _, lap in laps.iterrows()
        ]
        return laps[pd.Series(keep, index=laps.index, dtype=bool)]

    pole = next((d for d, p in _official_positions(session).items() if p == 1), None)
    picked: list = []
    for driver in session.laps["Driver"].unique():
        for seg in reversed(segments[-1:] if driver == pole else segments):
            mine = valid(seg[seg["Driver"] == driver])
            if len(mine) > 0:
                picked.extend(mine.index)
                break
    # Slice the session's own Laps (not pd.concat): a concatenated frame loses the session that
    # get_telemetry() needs, and every driver then drops out.
    return session.laps.loc[picked]


def extract_quali_traces(session) -> tuple[dict[str, dict], list[float]]:
    """driver -> {constructor, lap_time_s, is_pole, speed_kmh, throttle_pct, delta_s}, plus the
    shared distance grid (built from the field's median recorded lap distance). Empty ({}, [])
    when no driver has a representative lap with usable, distance-plausible telemetry. is_pole is
    the OFFICIAL qualifying P1 and stays all-False when that driver's lap was scrubbed."""
    reps = select_final_segment_laps(session)
    if len(reps) == 0:
        return {}, []

    laps_by_driver: dict[str, tuple] = {}
    for driver in reps["Driver"].unique():
        drv_laps = reps[reps["Driver"] == driver]
        lap = drv_laps.loc[drv_laps["LapTime"].idxmin()]
        try:
            tel = lap.get_telemetry().add_distance()
        except Exception:
            continue
        if "Distance" not in tel or len(tel) == 0:
            continue
        laps_by_driver[driver] = (lap, tel)
    if not laps_by_driver:
        return {}, []

    typical_distance = representative_max_distance_m([float(tel["Distance"].max()) for _, tel in laps_by_driver.values()])
    laps_by_driver = {
        d: (lap, tel)
        for d, (lap, tel) in laps_by_driver.items()
        if is_distance_plausible(float(tel["Distance"].max()), typical_distance)
    }
    if not laps_by_driver:
        return {}, []

    positions = _official_positions(session)
    official_pole = next((d for d, p in positions.items() if p == 1), None)
    lap_times_s = {d: laps_by_driver[d][0]["LapTime"].total_seconds() for d in laps_by_driver}
    pole_driver, reference_driver = resolve_pole_reference(list(laps_by_driver), lap_times_s, official_pole)
    nominal_max = representative_max_distance_m([float(tel["Distance"].max()) for _, tel in laps_by_driver.values()])
    grid = build_distance_grid(nominal_max)

    def time_on_grid_for(tel) -> list[float]:
        distance = tel["Distance"].tolist()
        query = fraction_aligned_query(grid, distance[-1], nominal_max)
        return resample_to_grid(distance, lap_relative_time_s(tel["Time"].dt.total_seconds().tolist()), query)

    pole_time_on_grid = time_on_grid_for(laps_by_driver[reference_driver][1])

    out: dict[str, dict] = {}
    for driver, (lap, tel) in laps_by_driver.items():
        distance = tel["Distance"].tolist()
        query = fraction_aligned_query(grid, distance[-1], nominal_max)
        out[driver] = {
            "constructor": team_name(lap.get("Team")),
            "lap_time_s": lap["LapTime"].total_seconds(),
            "is_pole": driver == pole_driver,
            "speed_kmh": resample_to_grid(distance, tel["Speed"].tolist(), query),
            "throttle_pct": resample_to_grid(distance, tel["Throttle"].tolist(), query),
            "delta_s": delta_to_pole_s(time_on_grid_for(tel), pole_time_on_grid),
        }
    return out, grid


def write_quali_traces(db: DBSession, session_id: int, session, traces: dict[str, dict], grid: list[float]) -> None:
    """Replace one session's QualiTrace rows with `traces` (caller commits)."""
    db.exec(delete(QualiTrace).where(QualiTrace.session_id == session_id))
    corners = [{"number": c.number, "distance_m": c.distance, "letter": c.letter} for c in get_corners(session)]
    for driver, d in traces.items():
        db.add(
            QualiTrace(
                session_id=session_id,
                driver=driver,
                constructor=d["constructor"],
                lap_time_s=d["lap_time_s"],
                is_pole=d["is_pole"],
                grid_m=grid,
                corners_json=corners,
                speed_kmh=d["speed_kmh"],
                throttle_pct=d["throttle_pct"],
                delta_s=d["delta_s"],
            )
        )


def store_quali_traces(data: WeekendData, db: DBSession) -> None:
    for code, session in data.sessions.items():
        if code not in ("Q", "SQ"):
            continue
        row = db.exec(
            select(Session).where(Session.weekend_id == data.weekend.id, Session.session_type == code)
        ).first()
        if row is None:
            continue
        # Optional-table rule: extract first and never delete on an empty read, so a `--force` re-ingest whose
        # telemetry soft-fails keeps the round's Fight to pole card.
        traces, grid = extract_quali_traces(session)
        # A fallback read (no segment split) may stand in for a missing card, but never replaces a stored one.
        stored = db.exec(select(QualiTrace).where(QualiTrace.session_id == row.id)).first()
        if not traces or (stored is not None and not qualifying_segments(session)):
            log.warning("quali traces: empty or unsplit read for %s, kept the stored rows", code)
            continue
        write_quali_traces(db, row.id, session, traces, grid)
    db.commit()
