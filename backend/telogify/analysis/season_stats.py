"""Season-wide headline stats for the landing page: total laps analysed, total km of
telemetry. Not a new class of number -- laps come straight from Stint.lap_times_json, the
same representative, clean-lap-filtered laps every other analysis function already reads.
"""

import logging
from collections.abc import Sequence

from sqlalchemy import func
from sqlmodel import Session as DBSession
from sqlmodel import select

from telogify.analysis.schedule import Event, is_final_round
from telogify.models import (
    Fingerprint, Insight, QualiInsight, RaceRestart, RaceStart, RaceWeekend, Session, Stint,
)

# Official circuit length in km, keyed by RaceWeekend.circuit_name (FastF1's event Location,
# e.g. "Melbourne", "Monte Carlo" -- not the full track name). A circuit missing from this
# table just doesn't contribute to total_km (its laps still count toward total_laps); this is
# a static physical-fact table like lib/teamColors.ts on the frontend, not a "hardcoded year".
CIRCUIT_LENGTH_KM: dict[str, float] = {
    "Melbourne": 5.278,
    "Shanghai": 5.451,
    "Suzuka": 5.807,
    "Sakhir": 5.412,
    "Jeddah": 6.174,
    "Miami Gardens": 5.412,
    "Imola": 4.909,
    "Monte Carlo": 3.337,
    "Montréal": 4.361,
    "Barcelona": 4.657,
    "Spielberg": 4.318,
    "Silverstone": 5.891,
    "Budapest": 4.381,
    "Spa-Francorchamps": 7.004,
    "Zandvoort": 4.259,
    "Monza": 5.793,
    "Baku": 6.003,
    "Marina Bay": 4.940,
    "Austin": 5.513,
    "Mexico City": 4.304,
    "São Paulo": 4.309,
    "Las Vegas": 6.201,
    "Lusail": 5.419,
    "Yas Island": 5.281,
    "Yas Marina": 5.281,  # FastF1's 2026 Location for Abu Dhabi (earlier seasons say "Yas Island")
    "Kuala Lumpur": 5.543,  # Sepang: 2026 R16, the Bahrain Grand Prix held in Malaysia
    "Madrid": 5.474,
}


def build_season_stats(year: int, db: DBSession) -> dict | None:
    """Total laps analysed and total km of telemetry across every ingested weekend of `year`.
    Returns None when the year has no weekends (same as build_season_snapshot)."""
    weekends = db.exec(select(RaceWeekend).where(RaceWeekend.year == year)).all()
    if not weekends:
        return None

    total_laps = 0
    total_km = 0.0
    for w in weekends:
        session_ids = [
            s.id for s in db.exec(select(Session).where(Session.weekend_id == w.id)).all()
        ]
        stints = db.exec(select(Stint).where(Stint.session_id.in_(session_ids))).all()
        weekend_laps = sum(len(s.lap_times_json) for s in stints)
        total_laps += weekend_laps

        length_km = CIRCUIT_LENGTH_KM.get(w.circuit_name)
        if length_km is not None:
            total_km += weekend_laps * length_km

    return {"year": year, "total_laps": total_laps, "total_km": round(total_km, 1)}


_log = logging.getLogger(__name__)


def build_season_wrap(year: int, db: DBSession) -> dict | None:
    """The season-finale digest's "how much data we looked at" figures for `year`. Counts of what
    is stored, plus km = laps x official lap length. km is None (left out of the email) when any
    weekend's circuit has no length in CIRCUIT_LENGTH_KM: an undercount would be mailed unreviewed.
    None when the year has no weekends."""
    stats = build_season_stats(year, db)
    if stats is None:
        return None
    unknown = sorted(
        {c for c in db.exec(select(RaceWeekend.circuit_name).where(RaceWeekend.year == year)) if c not in CIRCUIT_LENGTH_KM}
    )
    if unknown:
        # debug, not warning: /season/{y}/wrap calls this on every request. The digest logs its own warning.
        _log.debug("season wrap %s: no lap length for %s, km left out", year, ", ".join(unknown))
    weekend_ids = select(RaceWeekend.id).where(RaceWeekend.year == year)
    session_ids = select(Session.id).where(Session.weekend_id.in_(weekend_ids))

    def count(column, where) -> int:
        return int(db.exec(select(func.coalesce(func.sum(column), 0)).where(where)).one())

    return {
        "year": year,
        "total_laps": stats["total_laps"],
        "total_km": None if unknown else stats["total_km"],
        # One driver through one corner on one clean lap (each fingerprint row averages that many).
        "corner_passes": count(Fingerprint.clean_lap_count, Fingerprint.session_id.in_(session_ids)),
        "sessions": count(1, Session.weekend_id.in_(weekend_ids)),
        # One car's standing start, red-flag restarts included.
        "car_launches": count(1, RaceStart.session_id.in_(session_ids))
        + count(1, RaceRestart.session_id.in_(session_ids)),
        "insights": count(1, Insight.weekend_id.in_(weekend_ids))
        + count(1, QualiInsight.weekend_id.in_(weekend_ids)),
    }


def season_progress(year: int, db: DBSession, events: Sequence[Event]) -> dict:
    """How far `year` has got: races ingested, races on the calendar, and whether the season is
    over. Over = the last ingested RACE (not just any session: a weekend row exists from FP1) is
    the calendar's final round, the same rule as the finale digest (schedule.is_final_round).
    `events` is that year's schedule; empty (a failed fetch) gives rounds_total None, never over.
    `complete` means the final round has raced; an earlier round still held back (incomplete
    results) does not block it, so rounds_done can be below rounds_total."""
    raced = sorted(
        set(
            db.exec(
                select(RaceWeekend.round)
                .join(Session, Session.weekend_id == RaceWeekend.id)
                .where(RaceWeekend.year == year, Session.session_type == "R")
            ).all()
        )
    )
    scheduled = [e.round for e in events if e.round > 0]
    return {
        "rounds_done": len(raced),
        "rounds_total": len(scheduled) or None,
        "complete": bool(raced) and is_final_round(raced[-1], events),
    }
