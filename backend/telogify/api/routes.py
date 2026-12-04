"""Read endpoints for the weekend page (insights, pace, sectors, top speeds, qualifying
car character, tyre degradation, finishing order, session progress), plus subscribe."""

import csv
import io
import json
import logging
import re
import time
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlmodel import Session, select

from telogify.chipgen import render_text_chip_png
from telogify.subscriber_status import SubscriberStatus, can_transition

from telogify.analysis.schedule import Event, fetch_season_schedule, pick_next_event
from telogify.ingest.loader import _STALE_AFTER, session_schedule

from telogify.analysis.attribution import _driver_constructor_map
from telogify.analysis.degradation import REFERENCE_AGE_LAPS, fit_all_groups
from telogify.compounds import is_known_compound
from telogify.analysis.quali_character import (
    TOP_TEAMS_N,
    fastest_qualifier_per_constructor,
    label_car_character,
    pick_fastest_corner,
)
from telogify.analysis.race_pace import (
    constructor_distributions,
    driver_distributions,
    driver_stop_counts,
    stop_count_spread,
)
from telogify.analysis.results_views import build_quali_segments, places_gained
from telogify.analysis.sectors import (
    best_across_sessions,
    best_top_speeds,
    sector_dominance,
    team_practice_ranking,
)
from telogify.traced_examples import example_for, parse_trace
from telogify.analysis.season import (
    build_season_accel_by_round,
    build_season_accel_scatter,
    build_season_snapshot,
)
from telogify.analysis.season_deployment import PU_GROUPS, build_ranking, pu_map_applies
from telogify.analysis.season_start import build_season_start
from telogify.analysis.top_speeds import NEAR_CAR_AHEAD_S, summarize as summarize_top_speeds
from telogify.analysis.race_start import (
    NO_READING,
    NO_READING_LABEL,
    SKIP_LABEL,
    SPEED_DISTANCE_M,
    Skip,
    no_start_summary,
)
from telogify.analysis.season_export import COLUMNS as EXPORT_COLUMNS, season_export_rows
from telogify.analysis.season_stats import build_season_stats, build_season_wrap, season_progress
from telogify.ingest.results import (
    classified_gap,
    compound_letter,
    finishing_intervals,
    format_gap_label,
    format_total_time,
    laps_down,
    points_for_session,
    strategy_string,
)
from telogify.db import get_session, set_db_context, set_subscriber_context
from telogify.email import send_verification_email, send_welcome_email
from telogify.resend_webhooks import verify as verify_resend_webhook
from telogify.subscriptions import (
    hash_ip,
    hash_token,
    new_verify_token,
    normalize_email,
    parse_unsubscribe_token,
    signup_rate_limited,
    unsubscribe_token,
    verify_recaptcha,
)
from telogify.models import (
    Insight,
    LapTopSpeed,
    QualiCharacter,
    QualiInsight,
    QualiTrace,
    RaceStart,
    RaceStartSkip,
    RaceWeekend,
    SeasonDeploymentInsight,
    SectorBest,
    Session as SessionRow,
    SessionResult,
    StraightSegment,
    Stint,
    Subscriber,
    SubscriberAudit,
)

router = APIRouter()
logger = logging.getLogger(__name__)


def _client_ip(request: Request) -> str | None:
    """The visitor's address. In production the socket peer is Railway's proxy (every request arrived
    from 100.64.x), which put strangers in the same rate-limit bucket. Railway's edge sets X-Real-IP,
    replacing any copy the caller sent."""
    return request.headers.get("x-real-ip") or (request.client.host if request.client else None)

# Chronological order for a weekend page. Sprint weekends insert SQ/SPRINT before Q;
# sessions absent from a weekend are simply skipped, never shown as blanks or errors.
SESSION_ORDER = ["FP1", "FP2", "FP3", "SQ", "SPRINT", "Q", "R"]
PRACTICE_SESSIONS = ("FP1", "FP2", "FP3")


class SubscribeIn(BaseModel):
    email: str
    recaptcha_token: str = ""


class TokenIn(BaseModel):
    token: str = ""


def _weekend(db: Session, year: int, round: int) -> RaceWeekend:
    w = db.exec(
        select(RaceWeekend).where(RaceWeekend.year == year, RaceWeekend.round == round)
    ).first()
    if w is None:
        raise HTTPException(status_code=404, detail="weekend not found")
    return w


def _session_of(db: Session, weekend_id: int, session_type: str) -> SessionRow | None:
    return db.exec(
        select(SessionRow).where(
            SessionRow.weekend_id == weekend_id, SessionRow.session_type == session_type
        )
    ).first()


def _race_session(db: Session, weekend_id: int) -> SessionRow | None:
    """Sunday race session (explicit R, not sprint)."""
    return _session_of(db, weekend_id, "R")


def _driver_constructor(db: Session, session_id: int) -> dict[str, str]:
    rows = db.exec(select(SessionResult).where(SessionResult.session_id == session_id)).all()
    return {r.driver: r.constructor for r in rows if r.constructor}


def _weekend_sessions(db: Session, weekend_id: int) -> list[SessionRow]:
    rows = db.exec(select(SessionRow).where(SessionRow.weekend_id == weekend_id)).all()
    return sorted(rows, key=lambda r: SESSION_ORDER.index(r.session_type) if r.session_type in SESSION_ORDER else 99)


def _weekend_driver_constructor(db: Session, weekend_id: int) -> dict[str, str]:
    session_ids = [s.id for s in _weekend_sessions(db, weekend_id)]
    return _driver_constructor_map(db, session_ids)


def _session_by_type(sessions: list[SessionRow], session_type: str) -> SessionRow | None:
    return next((s for s in sessions if s.session_type == session_type), None)


def _loaded_weekend_ids(db: Session) -> set[int]:
    """Weekends with at least one loaded session. Ingest creates the RaceWeekend row before any
    session loads, so the row alone does not mean a weekend has happened."""
    return set(db.exec(select(SessionRow.weekend_id).distinct()).all())


@router.get("/weekends")
def list_weekends(db: Session = Depends(get_session)):
    loaded = _loaded_weekend_ids(db)
    rows = db.exec(
        select(RaceWeekend).order_by(RaceWeekend.year.asc(), RaceWeekend.round.asc())
    ).all()
    return [
        {
            "id": w.id,
            "year": w.year,
            "round": w.round,
            "event_name": w.event_name,
            "circuit_name": w.circuit_name,
            "country": w.country,
        }
        for w in rows
        if w.id in loaded
    ]


@router.get("/insights/traced")
def traced_insights(response: Response, limit: int = 24, db: Session = Depends(get_session)):
    """Real worked examples for /how-it-works: per published race insight, one prose number and the exact tool-return
    row it traces to (see traced_examples.py). Insights with no unambiguous source are left out. Newest first."""
    limit = max(1, min(limit, 60))
    rows = db.exec(
        select(Insight, RaceWeekend)
        .join(RaceWeekend, RaceWeekend.id == Insight.weekend_id)
        .order_by(RaceWeekend.year.desc(), RaceWeekend.round.desc(), Insight.slot)
    ).all()
    out = []
    for ins, w in rows:
        # Each insight's OWN trace (a regenerated slot may not share its siblings'), decoded per insight.
        ex = example_for(
            {
                "year": w.year, "round": w.round, "event_name": w.event_name,
                "header": ins.header, "explanation_web": ins.explanation_web,
            },
            parse_trace(ins.source_tool_calls_json),
        )
        if ex:
            out.append(ex)
        if len(out) >= limit:
            break
    response.headers["Cache-Control"] = "public, max-age=3600"
    return out


@router.get("/insights/latest")
def latest_insight(db: Session = Depends(get_session)):
    """Strongest insight (slot 1) of the most recent analysed weekend, for the landing page.
    Returns null when no insights have been published yet."""
    row = db.exec(
        select(Insight, RaceWeekend)
        .join(RaceWeekend, Insight.weekend_id == RaceWeekend.id)
        .order_by(RaceWeekend.year.desc(), RaceWeekend.round.desc(), Insight.slot.asc())
    ).first()
    if row is None:
        return None
    ins, w = row
    return {
        "slot": ins.slot,
        "header": ins.header,
        "explanation_web": ins.explanation_web,
        "year": w.year,
        "round": w.round,
        "event_name": w.event_name,
    }


_schedule_cache: dict[int, tuple[float, tuple[Event, ...]]] = {}
_EMPTY_SCHEDULE_TTL_S = 600
_SCHEDULE_TTL_S = 6 * 3600  # a cancelled or added round shows up within hours, not at the next restart


def _schedule_events(year: int) -> tuple[Event, ...]:
    """Cached wrapper around fetch_season_schedule, for the landing countdown, the weekend
    detail/sessions "not ingested yet" fallback, and the season weekends list. A non-empty result
    is cached for `_SCHEDULE_TTL_S` (a failed refresh keeps it), an empty one for `_EMPTY_SCHEDULE_TTL_S` only: a transient fetch failure
    (network blip, FastF1 hiccup) must self-heal within minutes rather than hiding a season's
    future rounds for the rest of the process's life (an `lru_cache` would keep serving the empty
    `()`). Not caching it at all cost 1-2 s on every off-season home-page load, while next year's
    calendar is unpublished."""
    now = time.monotonic()
    cached = _schedule_cache.get(year)
    if cached and now - cached[0] < (_SCHEDULE_TTL_S if cached[1] else _EMPTY_SCHEDULE_TTL_S):
        return cached[1]
    events = fetch_season_schedule(year) or (cached[1] if cached else ())  # a failed refresh keeps the last good schedule
    _schedule_cache[year] = (now, events)
    return events


_schedule_events.cache_clear = _schedule_cache.clear


@router.get("/next-race")
def next_race():
    """Next upcoming F1 event for the landing-page countdown. Reads FastF1's schedule live
    (disk-cached by FastF1, and per-season in-process). Returns null when the season is over
    and next year's schedule isn't out, or when FastF1 is unavailable, so the frontend simply
    hides the countdown."""
    now = datetime.utcnow()
    year = now.year
    ev = pick_next_event(list(_schedule_events(year)), now)
    if ev is None:
        year = now.year + 1
        ev = pick_next_event(list(_schedule_events(year)), now)
    if ev is None:
        return None
    return {
        "event_name": ev.name,
        "round": ev.round,
        "year": year,
        "date_utc": ev.date.isoformat() + "Z",
        "country": ev.country,
        "location": ev.location,
    }


@router.get("/season/{year}/weekends")
def season_weekends(year: int, db: Session = Depends(get_session)):
    """Every round on `year`'s calendar, ingested or not -- unlike /weekends (ingested only,
    relied on by lib/api.ts's latestWeekendPath), this is the full season fixture for the
    Weekends list page, so a not-yet-run round still appears with a countdown target instead of
    just being absent. Unions by round rather than only reading the live schedule, so an already-
    ingested round still shows (with date_utc null) even if the live FastF1 schedule fetch fails."""
    ingested = {
        w.round: w
        for w in db.exec(select(RaceWeekend).where(RaceWeekend.year == year)).all()
    }
    events = {e.round: e for e in _schedule_events(year)}
    loaded = _loaded_weekend_ids(db)
    out = []
    for r in sorted(set(ingested) | set(events)):
        w = ingested.get(r)
        ev = events.get(r)
        out.append(
            {
                "id": w.id if w else None,
                "year": year,
                "round": r,
                "event_name": w.event_name if w else (ev.name if ev else ""),
                "circuit_name": w.circuit_name if w else (ev.location if ev else ""),
                "country": w.country if w else (ev.country if ev else ""),
                "date_utc": ev.date.isoformat() + "Z" if ev else None,
                "ingested": w is not None and w.id in loaded,
            }
        )
    return out


@router.get("/weekends/{year}/{round}")
def weekend_detail(year: int, round: int, db: Session = Depends(get_session)):
    w = db.exec(
        select(RaceWeekend).where(RaceWeekend.year == year, RaceWeekend.round == round)
    ).first()
    if w is None:
        # Not yet ingested (a RaceWeekend row is only created by ingest) -- fall back to the
        # season fixture so a future weekend still renders a "coming soon" page instead of
        # 404ing. A genuinely invalid round (not on the calendar either) still 404s below.
        ev = next((e for e in _schedule_events(year) if e.round == round), None)
        if ev is None:
            raise HTTPException(status_code=404, detail="weekend not found")
        return {
            "id": None,
            "year": year,
            "round": round,
            "event_name": ev.name,
            "circuit_name": ev.location,
            "country": ev.country,
            "race_laps": None,
        }

    # Race distance in laps: the WINNER's classified lap count, not any driver's -- a winner by
    # definition completes the full race distance, so this is the one case get_session_results'
    # excluded `laps` field (unreliable for retirees, ~2 short of the real retirement lap) is
    # exactly right for.
    race_laps: int | None = None
    race_session = _race_session(db, w.id)
    if race_session is not None:
        winner = db.exec(
            select(SessionResult).where(
                SessionResult.session_id == race_session.id, SessionResult.position == 1
            )
        ).first()
        if winner is not None and winner.laps is not None:
            race_laps = int(winner.laps)

    return {
        "id": w.id,
        "year": w.year,
        "round": w.round,
        "event_name": w.event_name,
        "circuit_name": w.circuit_name,
        "country": w.country,
        "race_laps": race_laps,
    }


@router.get("/weekends/{year}/{round}/sessions")
def weekend_sessions(year: int, round: int, db: Session = Depends(get_session)):
    """Every session on this weekend's calendar, ingested or not, in chronological order.
    `status` is "loaded" once a session has been ingested; "unavailable" once its scheduled
    start plus `_STALE_AFTER` has passed with still no ingested row (this can't distinguish a
    genuinely cancelled session from a stuck ingest, but the frontend's copy is honest under
    either); null otherwise, while it's still upcoming or running. This is computed per
    response, not persisted, so it self-corrects the moment a late session actually ingests.
    `date_utc` is the session's scheduled start (null if FastF1's schedule doesn't have one),
    used by the frontend to count down to a session that hasn't happened yet. Falls back to
    ingested-only sessions with no date if the live FastF1 schedule fetch fails."""
    w = db.exec(
        select(RaceWeekend).where(RaceWeekend.year == year, RaceWeekend.round == round)
    ).first()
    if w is None and not any(e.round == round for e in _schedule_events(year)):
        # Same "not ingested AND not on the calendar either" check weekend_detail uses, so the
        # two sibling endpoints 404 in agreement rather than this one silently answering "zero
        # sessions" for a round that doesn't exist at all.
        raise HTTPException(status_code=404, detail="weekend not found")
    ingested = {s.session_type: s.status for s in _weekend_sessions(db, w.id)} if w else {}
    schedule = session_schedule(year, round)
    if not schedule:
        return [
            {"session_type": t, "status": s, "date_utc": None} for t, s in ingested.items()
        ]
    now = datetime.utcnow()
    out = []
    for code, _name, date in schedule:
        status = ingested.get(code)
        if status is None and date is not None and date + _STALE_AFTER <= now:
            status = "unavailable"
        out.append(
            {
                "session_type": code,
                "status": status,
                "date_utc": date.isoformat() + "Z" if date else None,
            }
        )
    return out


@router.get("/weekends/{year}/{round}/insights")
def weekend_insights(year: int, round: int, db: Session = Depends(get_session)):
    w = _weekend(db, year, round)
    rows = db.exec(
        select(Insight).where(Insight.weekend_id == w.id).order_by(Insight.slot)
    ).all()
    return [
        {"slot": r.slot, "header": r.header, "explanation_web": r.explanation_web} for r in rows
    ]


@router.get("/weekends/{year}/{round}/quali-insights")
def weekend_quali_insights(
    year: int, round: int, session: Literal["Q", "SQ"] = "Q", db: Session = Depends(get_session)
):
    w = _weekend(db, year, round)
    rows = db.exec(
        select(QualiInsight)
        .where(QualiInsight.weekend_id == w.id, QualiInsight.session_type == session)
        .order_by(QualiInsight.slot)
    ).all()
    return [
        {"slot": r.slot, "team": r.team, "header": r.header, "explanation_web": r.explanation_web}
        for r in rows
    ]


def _pace_row_to_dict(row) -> dict:
    s = row.stats
    return {
        "id": row.id,
        "label": row.label,
        "team": row.team,
        "gap_to_fastest_s": row.gap_to_fastest_s,
        "stats": {
            "mean": s.mean,
            "median": s.median,
            "q1": s.q1,
            "q3": s.q3,
            "whisker_low": s.whisker_low,
            "whisker_high": s.whisker_high,
            "outliers": s.outliers,
            "n_laps": s.n_laps,
            "compounds": s.compounds,
            "pace_ceiling": s.pace_ceiling,
        },
    }


@router.get("/weekends/{year}/{round}/pace")
def weekend_pace(
    year: int, round: int, session: str = "R", db: Session = Depends(get_session)
):
    w = _weekend(db, year, round)
    race = _session_of(db, w.id, session)
    if race is None:
        return {
            "drivers": [],
            "constructors": [],
            "stop_counts": {},
            "stop_count_spread": 0,
            "rank_metric": "median",
            "excludes_lap_1": True,
        }
    dc = _driver_constructor(db, race.id)
    stints = db.exec(select(Stint).where(Stint.session_id == race.id)).all()
    stint_dicts = [
        {
            "driver": s.driver,
            "constructor": dc.get(s.driver),
            "compound": s.compound,
            "lap_times": s.lap_times_json or [],
            "stint_number": s.stint_number,
            "lap_start": s.lap_start,
        }
        for s in stints
    ]
    stop_counts = driver_stop_counts(stint_dicts)
    return {
        "drivers": [_pace_row_to_dict(r) for r in driver_distributions(stint_dicts)],
        "constructors": [_pace_row_to_dict(r) for r in constructor_distributions(stint_dicts)],
        # The box plot pools every stint per driver regardless of stop count, so gaps are
        # already pit-equated; these two fields just flag when that equalization is shakier.
        "stop_counts": stop_counts,
        "stop_count_spread": stop_count_spread(stop_counts),
        "rank_metric": "median",
        "excludes_lap_1": True,
    }


PracticeCode = Literal["FP1", "FP2", "FP3"]


def _practice_sessions(db: Session, weekend_id: int) -> list[SessionRow]:
    return [s for s in _weekend_sessions(db, weekend_id) if s.session_type in PRACTICE_SESSIONS]


def _practice_sector_rows(db: Session, sessions: list[SessionRow]) -> list[dict]:
    return [
        {"driver": r.driver, "sector": r.sector, "best_time_s": r.best_time_s, "session_type": s.session_type}
        for s in sessions
        for r in db.exec(select(SectorBest).where(SectorBest.session_id == s.id)).all()
    ]


def _practice_speed_rows(db: Session, sessions: list[SessionRow]) -> list[dict]:
    return [
        {"driver": r.driver, "session_type": s.session_type, "max_speed_kmh": r.max_speed_kmh}
        for s in sessions
        for r in db.exec(select(StraightSegment).where(StraightSegment.session_id == s.id)).all()
        if r.max_speed_kmh is not None
    ]


@router.get("/weekends/{year}/{round}/sectors")
def weekend_sectors(
    year: int, round: int, session: PracticeCode | None = None, db: Session = Depends(get_session)
):
    """Best sector 1/2/3 in practice, per driver, tagged with which session each best came from.
    Pools every practice session unless `session` picks one. Indicative only: fuel loads and
    engine modes vary run to run."""
    w = _weekend(db, year, round)
    sessions = [s for s in _practice_sessions(db, w.id) if session in (None, s.session_type)]
    if not sessions:
        return {"indicative": True, "session": session, "drivers": [], "dominance": []}

    dc = _weekend_driver_constructor(db, w.id)
    bests = best_across_sessions(_practice_sector_rows(db, sessions))
    enriched = [
        {"driver": b.driver, "sector": b.sector, "best_time_s": b.best_time_s, "constructor": dc.get(b.driver)}
        for b in bests
    ]
    dominance = sector_dominance(enriched)
    return {
        "indicative": True,
        "session": session,
        "drivers": [
            {
                "driver": b.driver,
                "constructor": dc.get(b.driver),
                "sector": b.sector,
                "best_time_s": b.best_time_s,
                "session_type": b.session_type,
            }
            for b in bests
        ],
        "dominance": [
            {"sector": d.sector, "constructor": d.constructor, "best_time_s": d.best_time_s, "margin_s": d.margin_s}
            for d in dominance
        ],
    }


@router.get("/weekends/{year}/{round}/topspeeds")
def weekend_topspeeds(
    year: int, round: int, session: PracticeCode | None = None, db: Session = Depends(get_session)
):
    """Each driver's highest top speed in practice, km/h and mph, tagged with which session it
    came from. Pools every practice session unless `session` picks one. Indicative only."""
    w = _weekend(db, year, round)
    sessions = [s for s in _practice_sessions(db, w.id) if session in (None, s.session_type)]
    if not sessions:
        return {"indicative": True, "session": session, "drivers": []}

    dc = _weekend_driver_constructor(db, w.id)
    rows = _practice_speed_rows(db, sessions)
    bests = sorted(best_top_speeds(rows), key=lambda r: r["max_speed_kmh"], reverse=True)
    return {
        "indicative": True,
        "session": session,
        "drivers": [
            {
                "driver": b["driver"],
                "constructor": dc.get(b["driver"]),
                "max_speed_kmh": b["max_speed_kmh"],
                "max_speed_mph": b["max_speed_kmh"] * 0.621371,
                "session_type": b["session_type"],
            }
            for b in bests
        ],
    }


@router.get("/weekends/{year}/{round}/practice-ranking")
def weekend_practice_ranking(
    year: int, round: int, session: PracticeCode | None = None, db: Session = Depends(get_session)
):
    """Teams ranked by theoretical practice lap, pooled or for one session. `form_places` is
    rank movement since one session earlier (positive = gained): FPn against the session before
    it, pooled against the pool without its latest session. `form_from` is that earlier session
    and `form_to` the latest one in this view; both are null/unused when there is nothing earlier."""
    w = _weekend(db, year, round)
    sessions = _practice_sessions(db, w.id)
    codes = [s.session_type for s in sessions]
    if session is None:
        current, previous = sessions, sessions[:-1]
    elif session in codes:
        i = codes.index(session)
        current, previous = [sessions[i]], sessions[i - 1 : i] if i else []
    else:
        current, previous = [], []

    weekend_dc = _weekend_driver_constructor(db, w.id)
    # A driver's team is the one they drove for in THAT session; some practice results carry a blank team.
    dc = {s.session_type: {**weekend_dc, **_driver_constructor(db, s.id)} for s in sessions}

    def rank(of: list[SessionRow]) -> list[dict]:
        def tag(rows: list[dict]) -> list[dict]:
            return [{**r, "constructor": dc[r["session_type"]].get(r["driver"])} for r in rows]

        return team_practice_ranking(
            tag(_practice_sector_rows(db, of)), tag(_practice_speed_rows(db, of))
        )

    before = {r["constructor"]: r["rank"] for r in rank(previous)}
    rows = rank(current)
    for r in rows:
        prev_rank = before.get(r["constructor"])
        r["form_places"] = prev_rank - r["rank"] if prev_rank and r["rank"] else None
        kmh = r["top_speed_kmh"]
        r["top_speed_mph"] = None if kmh is None else kmh * 0.621371
    return {
        "session": session,
        "form_from": previous[-1].session_type if previous else None,
        "form_to": current[-1].session_type if current else None,
        "rows": rows,
    }


@router.get("/weekends/{year}/{round}/quali-character")
def weekend_quali_character(
    year: int, round: int, session: Literal["Q", "SQ"] = "Q", db: Session = Depends(get_session)
):
    """Car-character comparison from the top teams' fastest qualifying laps: lap time,
    top speed, minimum speed, speed through the fastest corner (picked once across the
    compared teams), and full-throttle percentage, with labels derived from those
    numbers. Limited to TOP_TEAMS_N teams so "leader" labels reflect the front of the
    field being compared, not diluted by the whole grid. `session` picks main Qualifying
    ("Q", default) or Sprint Qualifying ("SQ")."""
    w = _weekend(db, year, round)
    sessions = _weekend_sessions(db, w.id)
    session_row = _session_by_type(sessions, session)
    if session_row is None:
        return {"session_type": None, "rows": [], "fastest_corner_number": None, "sector_dominance": []}

    qc_rows = db.exec(select(QualiCharacter).where(QualiCharacter.session_id == session_row.id)).all()
    driver_rows = [
        {
            "constructor": r.constructor,
            "driver": r.driver,
            "lap_time_s": r.lap_time_s,
            "top_speed_kmh": r.top_speed_kmh,
            "min_speed_kmh": r.min_speed_kmh,
            "full_throttle_pct": r.full_throttle_pct,
            "corner_speeds": {int(k): v for k, v in (r.corner_speeds_json or {}).items()},
        }
        for r in qc_rows
        if r.constructor and r.lap_time_s is not None
    ]
    reps = fastest_qualifier_per_constructor(driver_rows)[:TOP_TEAMS_N]
    labeled = label_car_character(reps)

    dc = _weekend_driver_constructor(db, w.id)
    sector_rows = [
        {"driver": r.driver, "sector": r.sector, "best_time_s": r.best_time_s, "constructor": dc.get(r.driver)}
        for r in db.exec(select(SectorBest).where(SectorBest.session_id == session_row.id)).all()
    ]
    dominance = sector_dominance(sector_rows)
    fastest_corner_number = pick_fastest_corner(reps)

    return {
        "session_type": session_row.session_type,
        "rows": [
            {
                "constructor": r.constructor,
                "driver": r.driver,
                "lap_time_s": r.lap_time_s,
                "top_speed_kmh": r.top_speed_kmh,
                "min_speed_kmh": r.min_speed_kmh,
                "full_throttle_pct": r.full_throttle_pct,
                "fastest_corner_kmh": r.fastest_corner_kmh,
                "drag_label": r.drag_label,
                "is_top_speed_leader": r.is_top_speed_leader,
                "is_corner_speed_leader": r.is_corner_speed_leader,
                "is_grip_leader": r.is_grip_leader,
            }
            for r in labeled
        ],
        "fastest_corner_number": fastest_corner_number,
        "sector_dominance": [
            {"sector": d.sector, "constructor": d.constructor, "best_time_s": d.best_time_s, "margin_s": d.margin_s}
            for d in dominance
        ],
    }


@router.get("/weekends/{year}/{round}/quali-trace")
def weekend_quali_trace(
    year: int, round: int, session: Literal["Q", "SQ"] = "Q", db: Session = Depends(get_session)
):
    """Distance-aligned telemetry (speed, throttle, delta-to-pole) for every driver's fastest
    lap in the requested qualifying-style session, for "the fight to pole" (Q) or "the fight
    to sprint pole" (SQ). Rows are ordered by official qualifying classification, so
    drivers[0]/drivers[1] are P1/P2; every driver with a usable lap is included even though the
    frontend renders only the top two. `pole_driver`/`pole_lap_time_s` are the OFFICIAL pole
    sitter and their Q3 time -- when the pole sitter has no usable trace (telemetry scrubbed)
    they are still reported here while no row is flagged is_pole, so the frontend can relabel
    the chart honestly."""
    empty = {"session_type": None, "grid_m": [], "corners": [], "drivers": [], "unavailable": [], "pole_driver": None, "pole_lap_time_s": None}
    w = _weekend(db, year, round)
    sessions = _weekend_sessions(db, w.id)
    session_row = _session_by_type(sessions, session)
    if session_row is None:
        return empty

    rows = db.exec(select(QualiTrace).where(QualiTrace.session_id == session_row.id)).all()
    if not rows:
        return {**empty, "session_type": session_row.session_type}

    results = db.exec(select(SessionResult).where(SessionResult.session_id == session_row.id)).all()
    positions = {r.driver: r.position for r in results if r.position is not None}
    pole = next((r for r in results if r.position == 1), None)
    pole_lap_time_s = (pole.q3_time_s or pole.q2_time_s or pole.q1_time_s) if pole else None

    # official classification first (P1, P2, ...), then any driver without a position by lap time
    rows = sorted(rows, key=lambda r: (positions.get(r.driver) is None, positions.get(r.driver, 0), r.lap_time_s or 0.0))

    # Everyone in the results with no trace row: best_lap_s says whether they set a time at all
    # (a real lap whose telemetry was unusable) or not (no lap to show), so the chart can say which.
    traced = {r.driver for r in rows}
    unavailable = sorted(
        (
            {
                "driver": r.driver,
                "constructor": r.constructor,
                "position": r.position,
                "best_lap_s": r.q3_time_s or r.q2_time_s or r.q1_time_s,
            }
            for r in results
            if r.driver not in traced
        ),
        key=lambda u: (u["position"] is None, u["position"] or 0, u["driver"]),
    )

    return {
        "session_type": session_row.session_type,
        "grid_m": rows[0].grid_m,
        "corners": rows[0].corners_json,
        "pole_driver": pole.driver if pole else None,
        "pole_lap_time_s": pole_lap_time_s,
        "unavailable": unavailable,
        "drivers": [
            {
                "driver": r.driver,
                "constructor": r.constructor,
                "position": positions.get(r.driver),
                "lap_time_s": r.lap_time_s,
                "is_pole": (positions.get(r.driver) == 1) if positions else r.is_pole,
                "speed_kmh": r.speed_kmh,
                "throttle_pct": r.throttle_pct,
                "delta_s": r.delta_s,
            }
            for r in rows
        ],
    }


@router.get("/weekends/{year}/{round}/quali-results")
def weekend_quali_results(
    year: int, round: int, session: Literal["Q", "SQ"] = "Q", db: Session = Depends(get_session)
):
    """Segment ladder (Q3/Q2/Q1 or SQ3/SQ2/SQ1): every runner's best time in each segment they entered,
    the cut time and gaps, all computed here. `segments` is empty when the session is missing or carries
    no segment times, so the page can hide the graphic."""
    w = _weekend(db, year, round)
    session_row = _session_of(db, w.id, session)
    if session_row is None:
        return {"session_type": None, "segments": []}
    results = db.exec(select(SessionResult).where(SessionResult.session_id == session_row.id)).all()
    return build_quali_segments(
        [
            {"driver": r.driver, "constructor": r.constructor, "position": r.position,
             "q1_s": r.q1_time_s, "q2_s": r.q2_time_s, "q3_s": r.q3_time_s}
            for r in results
        ],
        session_row.session_type,
    )


@router.get("/weekends/{year}/{round}/degradation")
def weekend_degradation(
    year: int, round: int, session: str = "R", db: Session = Depends(get_session)
):
    """Fuel-corrected lap time vs tyre age, per team and compound: the slope is the
    degradation rate, the cost is what that slope adds up to by a reference tyre age."""
    w = _weekend(db, year, round)
    race = _session_of(db, w.id, session)
    if race is None:
        return {"fits": [], "points": [], "reference_age_laps": None}

    dc = _driver_constructor(db, race.id)
    stints = db.exec(select(Stint).where(Stint.session_id == race.id)).all()
    points: list[dict] = []
    for st in stints:
        constructor = dc.get(st.driver)
        if constructor is None or not is_known_compound(st.compound):
            continue
        ages = st.tyre_ages_json or []
        times = st.lap_times_json or []
        for age, t in zip(ages, times):
            if age is None:
                continue
            points.append(
                {"constructor": constructor, "compound": st.compound, "tyre_age": age, "lap_time_s": t}
            )

    fits = fit_all_groups(points)

    return {
        "reference_age_laps": REFERENCE_AGE_LAPS,
        "points": points,
        "fits": [
            {
                "constructor": f.constructor,
                "compound": f.compound,
                "slope_s_per_lap": f.slope_s_per_lap,
                "intercept_s": f.intercept_s,
                "cost_at_reference_s": f.cost_at_reference_s,
                "n_laps": f.n_laps,
                "flagged": f.flagged,
            }
            for f in fits
        ],
    }


@router.get("/weekends/{year}/{round}/race-top-speeds")
def weekend_race_top_speeds(year: int, round: int, db: Session = Depends(get_session)):
    """Main race only: every clean green-flag lap's highest sampled speed per driver, fastest median first,
    each lap flagged when within `near_gap_s` of the car ahead at the timing line (a tow proxy, not a
    measurement; see analysis/top_speeds.py). `drivers` is empty when the round has no rows."""
    w = _weekend(db, year, round)
    race = _race_session(db, w.id)
    if race is None:
        return {"drivers": [], "race_max": None, "near_gap_s": NEAR_CAR_AHEAD_S}
    rows = db.exec(select(LapTopSpeed).where(LapTopSpeed.session_id == race.id)).all()
    out = summarize_top_speeds(
        [{"driver": r.driver, "lap": r.lap, "top_speed_kmh": r.top_speed_kmh, "gap_ahead_s": r.gap_ahead_s} for r in rows]
    )
    dc = _driver_constructor(db, race.id)
    for d in out["drivers"]:
        d["constructor"] = dc.get(d["driver"])
    return {**out, "near_gap_s": NEAR_CAR_AHEAD_S}


@router.get("/weekends/{year}/{round}/race-start")
def weekend_race_start(year: int, round: int, db: Session = Depends(get_session)):
    """Standing-start figures off the grid: seconds from lights out to 100 (and, when the field gets
    there, 200) km/h, and speed after `speed_distance_m` metres. Fastest first. Main race only (no session parameter: a sprint has no such card). `compound`
    is the letter of the tyre the driver started on (their first stint), null when unknown."""
    w = _weekend(db, year, round)
    race = _race_session(db, w.id)
    if race is None:
        # No race session yet: same shape, a distinct status the frontend never renders a card for.
        return {"status": "absent", "summary": None, "not_listed": [], "rows": []}
    rows = db.exec(select(RaceStart).where(RaceStart.session_id == race.id)).all()
    # Only a driver's FIRST stint: if its compound is unknown the start tyre is unknown, never
    # the next stint's compound.
    first_compound: dict[str, str | None] = {}
    for s in db.exec(
        select(Stint).where(Stint.session_id == race.id).order_by(Stint.stint_number)
    ).all():
        if s.driver not in first_compound:
            first_compound[s.driver] = compound_letter(s.compound) if is_known_compound(s.compound) else None
    # The round's time metric: to 200 km/h when it has those times, else to 100 km/h.
    to_kmh = 200 if any(r.t_0_200_s is not None for r in rows) else 100

    def total(r: RaceStart) -> float:
        # Same fallback as the frontend's rowTotal: a 200 round's row without a 0-200 time is ranked
        # on its 0-100, never a None that would 500 the sort.
        return r.t_0_200_s if to_kmh == 200 and r.t_0_200_s is not None else r.t_0_100_s

    # Power-unit grouping, only when the supply map applies to this season AND covers every team
    # in the field (a partial map would silently drop cars from the power-unit view).
    pu_groups = (
        [{"name": g.name, "works_team": g.works_team, "teams": list(g.teams)} for g in PU_GROUPS]
        if pu_map_applies(year, {r.constructor for r in rows})
        else []
    )

    # Who is NOT on the list, and why: the race's classification (DNS included) minus the listed
    # drivers. The reason comes from the extraction; a driver with none recorded (a round extracted
    # before reasons were stored) reads "No start reading recorded", so a round is never claimed
    # complete when it is not.
    listed = {r.driver for r in rows}
    skips = {s.driver: s for s in db.exec(select(RaceStartSkip).where(RaceStartSkip.session_id == race.id)).all()}
    roster = {r.driver: r.constructor for r in db.exec(select(SessionResult).where(SessionResult.session_id == race.id)).all()}
    order = {why.value: i for i, why in enumerate(Skip)}
    not_listed = []
    for driver in (set(roster) | set(skips)) - listed:
        skip = skips.get(driver)
        reason = skip.reason if skip else NO_READING
        not_listed.append(
            {
                "driver": driver,
                "constructor": (skip.constructor if skip and skip.constructor else roster.get(driver)),
                "reason": reason,
                "label": SKIP_LABEL[Skip(reason)] if skip else NO_READING_LABEL,
            }
        )
    not_listed.sort(key=lambda n: (order.get(n["reason"], len(order)), n["driver"]))

    # No timing rows: the race had no comparable start (or none was read). Say which, plainly.
    summary = no_start_summary({s.reason for s in skips.values()}) if not rows else None

    return {
        "status": "ok" if rows else "none",
        "summary": summary,
        "not_listed": not_listed,
        "to_kmh": to_kmh,
        "speed_distance_m": SPEED_DISTANCE_M,
        "pu_groups": pu_groups,
        "rows": [
            {
                "driver": r.driver,
                "constructor": r.constructor,
                "t_0_100_s": r.t_0_100_s,
                "t_100_200_s": None if r.t_0_200_s is None else r.t_0_200_s - r.t_0_100_s,
                "t_0_200_s": r.t_0_200_s,
                "v_75m_kmh": r.v_75m_kmh,
                "compound": first_compound.get(r.driver),
            }
            for r in sorted(rows, key=total)
        ],
    }


@router.get("/weekends/{year}/{round}/results")
def weekend_results(
    year: int, round: int, session: str = "R", db: Session = Depends(get_session)
):
    w = _weekend(db, year, round)
    race = _session_of(db, w.id, session)
    if race is None:
        return []
    rows = db.exec(
        select(SessionResult)
        .where(SessionResult.session_id == race.id)
        .order_by(SessionResult.position)
    ).all()
    leader_laps = next((r.laps for r in rows if r.position == 1), None)

    # Per-driver compound sequence from the race stints, ordered by stint number.
    stints = db.exec(
        select(Stint).where(Stint.session_id == race.id).order_by(Stint.stint_number)
    ).all()
    compounds_by_driver: dict[str, list[str | None]] = {}
    stints_by_driver: dict[str, list[dict]] = {}
    for s in stints:
        compounds_by_driver.setdefault(s.driver, []).append(s.compound)
        # compound None = no known tyre data (is_known_compound), drawn as an unlabelled segment
        stints_by_driver.setdefault(s.driver, []).append({
            "compound": s.compound if is_known_compound(s.compound) else None,
            "lap_start": s.lap_start,
            "lap_end": s.lap_end,
        })

    # Start position. ONE source per race, never per row (a penalised official grid compared with an unpenalised
    # qualifying slot would invent gains): the official grid when every starter has one, else the classified
    # Q/SQ position for everyone. Grid penalties and pit-lane starts are only reflected by the official grid.
    # A car with no grid slot AND no completed lap never started, whatever the feed calls it ("Did not start", "Withdrew",
    # "Illness", "Accident": 2021-2023 Italian/Abu Dhabi/Azerbaijan sprint cases); only a car that DID run and still has no slot is
    # missing data. (laps == 0 exactly, not "no laps recorded": a degraded feed with empty laps must still fall back.)
    starters = [
        r for r in rows
        if (r.status or "").strip().lower() != "did not start" and not (r.grid is None and r.laps == 0)
    ]
    # ...and at least one real slot: a feed that fills every cell with 0 (unknown, not "everyone from the pit lane") must
    # fall back, not paint the whole field PL.
    official = bool(starters) and all(r.grid is not None for r in starters) and any((r.grid or 0) > 0 for r in starters)
    grid_by_driver: dict[str, int | None] = {}
    if official:
        grid_by_driver = {r.driver: r.grid for r in rows}
    else:
        grid_session = _session_of(db, w.id, {"R": "Q", "SPRINT": "SQ"}.get(session, ""))
        if grid_session is not None:
            grid_by_driver = {
                g.driver: g.position
                for g in db.exec(select(SessionResult).where(SessionResult.session_id == grid_session.id)).all()
            }

    def gap_or_time(r: SessionResult) -> str:
        if r.position == 1 and r.total_time_s is not None:
            return format_total_time(r.total_time_s) or "leader"
        return format_gap_label(r.position, r.gap_to_leader, r.laps, leader_laps, r.status)

    # Numeric gaps for the Finishing order switcher (`gap_label` stays the default text and is what the agent
    # tools share). Both are null for a car with no honest seconds figure (lapped, retired, missing time).
    gaps = [classified_gap(r.position, r.gap_to_leader, r.laps, leader_laps, r.status) for r in rows]
    intervals = finishing_intervals(gaps)

    return [
        {
            "position": r.position,
            "driver": r.driver,
            "constructor": r.constructor,
            "gap_label": gap_or_time(r),
            "gap_to_leader_s": gaps[i],
            "interval_s": intervals[i],
            "points": points_for_session(race.session_type, r.position),
            "strategy": strategy_string(compounds_by_driver.get(r.driver, [])),
            "status": (r.status or "").strip() or None,
            # Only a Lapped finisher is "laps down": a car that retired on lap 10 is not "+61 laps".
            "laps_down": laps_down(r.laps, leader_laps) if (r.status or "").strip().lower() == "lapped" else None,
            # Lapped cars only: seconds behind the leader when both had completed this car's last lap.
            "lapped_gap_s": r.lapped_gap_s if (r.status or "").strip().lower() == "lapped" else None,
            # A pit-lane start (official grid 0) is not a slot: grid is None and `pit_lane` says why.
            "grid": grid_by_driver.get(r.driver) or None,
            "pit_lane": official and grid_by_driver.get(r.driver) == 0 and (r.status or "").strip().lower() != "did not start",
            "grid_source": "official" if official else "qualifying",
            "places_gained": places_gained(grid_by_driver.get(r.driver) or None, r.position, r.status),
            "stints": stints_by_driver.get(r.driver, []),
        }
        for i, r in enumerate(rows)
    ]


def _session_sectors_payload(db: Session, session: SessionRow, dc: dict[str, str]) -> dict:
    rows = [
        {"driver": r.driver, "sector": r.sector, "best_time_s": r.best_time_s, "session_type": session.session_type}
        for r in db.exec(select(SectorBest).where(SectorBest.session_id == session.id)).all()
    ]
    bests = best_across_sessions(rows)
    dominance = sector_dominance(
        [
            {"driver": b.driver, "sector": b.sector, "best_time_s": b.best_time_s, "constructor": dc.get(b.driver)}
            for b in bests
        ]
    )
    return {
        "indicative": session.session_type in PRACTICE_SESSIONS or session.session_type == "SQ",
        "drivers": [
            {
                "driver": b.driver,
                "constructor": dc.get(b.driver),
                "sector": b.sector,
                "best_time_s": b.best_time_s,
                "session_type": b.session_type,
            }
            for b in bests
        ],
        "dominance": [
            {"sector": d.sector, "constructor": d.constructor, "best_time_s": d.best_time_s, "margin_s": d.margin_s}
            for d in dominance
        ],
    }


def _session_topspeeds_payload(db: Session, session: SessionRow, dc: dict[str, str]) -> dict:
    rows = [
        {"driver": r.driver, "session_type": session.session_type, "max_speed_kmh": r.max_speed_kmh}
        for r in db.exec(select(StraightSegment).where(StraightSegment.session_id == session.id)).all()
        if r.max_speed_kmh is not None
    ]
    bests = sorted(best_top_speeds(rows), key=lambda r: r["max_speed_kmh"], reverse=True)
    return {
        "indicative": session.session_type in PRACTICE_SESSIONS or session.session_type == "SQ",
        "drivers": [
            {
                "driver": b["driver"],
                "constructor": dc.get(b["driver"]),
                "max_speed_kmh": b["max_speed_kmh"],
                "max_speed_mph": b["max_speed_kmh"] * 0.621371,
                "session_type": b["session_type"],
            }
            for b in bests
        ],
    }


def _session_order_payload(db: Session, session: SessionRow) -> list[dict]:
    rows = db.exec(
        select(SessionResult)
        .where(SessionResult.session_id == session.id)
        .order_by(SessionResult.position)
    ).all()
    leader_laps = next((r.laps for r in rows if r.position == 1), None)

    def gap_or_time(r: SessionResult) -> str:
        if r.position == 1 and r.total_time_s is not None:
            return format_total_time(r.total_time_s) or "leader"
        return format_gap_label(r.position, r.gap_to_leader, r.laps, leader_laps, r.status)

    return [
        {
            "position": r.position,
            "driver": r.driver,
            "constructor": r.constructor,
            "gap_label": gap_or_time(r),
        }
        for r in rows
    ]


@router.get("/weekends/{year}/{round}/session-summary")
def weekend_session_summary(
    year: int, round: int, session: str, db: Session = Depends(get_session)
):
    """Light per-session read for sprint qualifying: sectors, top speeds, classification."""
    w = _weekend(db, year, round)
    ses = _session_of(db, w.id, session)
    if ses is None:
        return {
            "session_type": None,
            "sectors": {"indicative": True, "drivers": [], "dominance": []},
            "topspeeds": {"indicative": True, "drivers": []},
            "order": [],
        }

    dc = _driver_constructor(db, ses.id)
    return {
        "session_type": ses.session_type,
        "sectors": _session_sectors_payload(db, ses, dc),
        "topspeeds": _session_topspeeds_payload(db, ses, dc),
        "order": _session_order_payload(db, ses),
    }


@router.get("/season/{year}")
def season_snapshot(year: int, db: Session = Depends(get_session)):
    """Season-long rollup, one entry per constructor: overall rank (0.6 race / 0.4 quali,
    recency-weighted across rounds), per-metric season means with spread, round-by-round trend,
    and a thin-data confidence flag. Every figure aggregates numbers already computed at the
    weekend level."""
    snapshot = build_season_snapshot(year, db)
    if snapshot is None:
        raise HTTPException(status_code=404, detail="no weekends for year")
    return snapshot


@router.get("/season/{year}/stats")
def season_stats(year: int, db: Session = Depends(get_session)):
    """Landing-page headline stats: total laps analysed and total km of telemetry across
    every ingested weekend of `year`."""
    stats = build_season_stats(year, db)
    if stats is None:
        raise HTTPException(status_code=404, detail="no weekends for year")
    return stats


@router.get("/season/{year}/wrap")
def season_wrap(year: int, db: Session = Depends(get_session)):
    """The season's headline figures (the same six the finale digest prints) plus `progress`:
    races done, races on the calendar, and whether the season is over (schedule.is_final_round)."""
    wrap = build_season_wrap(year, db)
    if wrap is None:
        raise HTTPException(status_code=404, detail="no weekends for year")
    return {**wrap, "progress": season_progress(year, db, _schedule_events(year))}


@router.get("/season/{year}/insights")
def season_insights(year: int, db: Session = Depends(get_session)):
    """Every published race insight of the season (all slots), in calendar order, for the home page's
    off-season panel."""
    rows = db.exec(
        select(Insight, RaceWeekend)
        .join(RaceWeekend, Insight.weekend_id == RaceWeekend.id)
        .where(RaceWeekend.year == year)
        .order_by(RaceWeekend.round.asc(), Insight.slot.asc())
    ).all()
    return [
        {
            "year": w.year,
            "round": w.round,
            "event_name": w.event_name,
            "slot": ins.slot,
            "header": ins.header,
            "explanation_web": ins.explanation_web,
        }
        for ins, w in rows
    ]


@router.get("/season/{year}/podiums")
def season_podiums(year: int, db: Session = Depends(get_session)):
    """Each analysed round's main-race podium (classified positions 1-3), in calendar order, for the
    season report. Driver codes; the frontend maps them to names. A round whose race isn't in yet is left out."""
    rows = db.exec(
        select(RaceWeekend, SessionResult)
        .join(SessionRow, SessionRow.weekend_id == RaceWeekend.id)
        .join(SessionResult, SessionResult.session_id == SessionRow.id)
        .where(RaceWeekend.year == year, SessionRow.session_type == "R", SessionResult.position.in_([1, 2, 3]))
        .order_by(RaceWeekend.round.asc(), SessionResult.position.asc())
    ).all()
    out: dict[int, dict] = {}
    for w, r in rows:
        out.setdefault(w.round, {"round": w.round, "event_name": w.event_name, "podium": []})["podium"].append(
            {"position": r.position, "driver": r.driver, "constructor": r.constructor}
        )
    return list(out.values())


@router.get("/season/{year}/export.csv")
def season_export(year: int, db: Session = Depends(get_session)):
    """The Trends page's figures as CSV, one row per team per round (analysis/season_export.py).
    Built from the same payloads the page draws, so a downloaded figure matches the page."""
    snapshot = build_season_snapshot(year, db)
    if snapshot is None:
        raise HTTPException(status_code=404, detail="no weekends for year")
    by_round = build_season_accel_by_round(year, db)
    scatter = build_season_accel_scatter(year, db, by_round)
    pu_ranking = build_ranking(scatter, by_round) if pu_map_applies(year, set(scatter)) else []
    pu_groups = [{"name": g.name, "teams": list(g.teams)} for g in PU_GROUPS]
    rows = season_export_rows(snapshot, build_season_start(year, db), pu_ranking, pu_groups)
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=EXPORT_COLUMNS)
    writer.writeheader()
    writer.writerows(rows)
    return Response(
        buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="telogify-{year}-season.csv"'},
    )


@router.get("/season/{year}/race-start")
def season_race_start(year: int, db: Session = Depends(get_session)):
    """Season race starts, teams and power units only: per round the gap to that round's best
    start (median of each group's cars), plus a recency-weighted season gap and rank movement.
    `views.pu` is present only when the power-unit supply map describes this season. No 404 for
    an empty season (`views` is just empty), like /deployment."""
    return build_season_start(year, db)


@router.get("/season/{year}/deployment")
def season_deployment_scatter(year: int, db: Session = Depends(get_session)):
    """Season-wide deployment section: `scatter` is the pooled (speed, longitudinal accel)
    points per constructor, full-throttle/no-brake/low-lateral-g only
    ({constructor: [[speed, accel], ...]}). `pu_groups` is the season's team -> power-unit
    manufacturer supply map ([{name, works_team, teams}]). `insights` is the LLM-written
    verdict per power-unit manufacturer, ranked best to worst (`telogify run-season-deployment`
    generates it; empty until then, in which case the frontend falls back to a deterministic
    read of `scatter`). `ranking` is the table behind them: every power unit best to worst on the
    season-pooled package score, its m/s^2 gap to the best, and the form arrow (places gained or
    lost on recent rounds vs the whole season; null below 4 rounds)."""
    rows = db.exec(
        select(SeasonDeploymentInsight)
        .where(SeasonDeploymentInsight.year == year)
        .order_by(SeasonDeploymentInsight.rank)
    ).all()
    by_round = build_season_accel_by_round(year, db)
    scatter = build_season_accel_scatter(year, db, by_round)
    return {
        "scatter": scatter,
        "ranking": build_ranking(scatter, by_round) if pu_map_applies(year, set(scatter)) else [],
        "pu_groups": [
            {"name": g.name, "works_team": g.works_team, "teams": list(g.teams)} for g in PU_GROUPS
        ],
        "insights": [
            {
                "slot": r.rank,
                "header": r.header,
                "explanation_web": r.explanation_web,
                "pu": r.pu_name,
                "works_team": r.works_team,
                "teams": r.teams_json,
            }
            for r in rows
        ],
    }


@router.post("/subscribe")
def subscribe(body: SubscribeIn, request: Request, db: Session = Depends(get_session)):
    """Start double opt-in. Always answers the same thing, whatever the address's real state.

    The old handler returned `already_subscribed`, which let anyone test whether a given address
    was on the list. Every branch below returns the identical 202 instead, so the response
    carries no information about who is subscribed.

    Runs entirely in service scope, unlike the three token-driven endpoints, because rate
    limiting and audit logging both read and write the audit table, which the restricted RLS
    role deliberately cannot touch. That is a deliberate asymmetry: the endpoints worth
    restricting are the ones an attacker probes with guessed tokens, and those are restricted.
    """
    same_answer = {"status": "check_your_inbox"}
    ip_hash = hash_ip(_client_ip(request))
    user_agent = request.headers.get("user-agent")
    email = normalize_email(body.email)

    if email is None:
        # The only case worth a real error: the visitor mistyped and can fix it.
        raise HTTPException(422, "That does not look like an email address.")

    def set_ctx() -> None:
        # Re-applied before every commit, not set once: the GUCs are transaction-local, so each
        # commit discards them. Without this the audit TRIGGER's own rows (row_inserted /
        # row_updated) land with a null IP and user agent, since only the app-written rows carry
        # those columns explicitly. Keeps scope=service, which this endpoint needs for the audit
        # table; the actor fields are context for the log, not an access grant.
        set_db_context(db, scope="service", actor_key=f"email:{email}",
                       actor_ip_hash=ip_hash, actor_user_agent=user_agent)

    def audit(action: str) -> None:
        set_ctx()
        db.add(SubscriberAudit(email=email, action=action, actor_ip_hash=ip_hash,
                               actor_user_agent=user_agent, actor_key=f"email:{email}"))
        db.commit()

    if signup_rate_limited(db, ip_hash=ip_hash, email=email):
        audit("blocked_rate_limit")
        raise HTTPException(429, "Too many signup attempts. Try again later.")

    if not verify_recaptcha(body.recaptcha_token, _client_ip(request)):
        audit("blocked_captcha")
        raise HTTPException(400, "Could not verify that you are human. Please try again.")

    existing = db.exec(select(Subscriber).where(Subscriber.email == email)).first()
    if existing and not can_transition(existing.status, SubscriberStatus.PENDING):
        # Deliberately silent: no second email, and the same response as everyone else. Also
        # blocks a hard-bounced or complained address from being quietly reactivated by
        # resubmitting the same form -- see resend_webhooks.py for how those statuses get set.
        audit("signup_requested")
        return same_answer

    token, token_hash, expires = new_verify_token()
    if existing:
        existing.status = "pending"
        existing.verify_token_hash = token_hash
        existing.verify_expires_at = expires
        db.add(existing)
    else:
        db.add(Subscriber(email=email, status="pending", verify_token_hash=token_hash,
                          verify_expires_at=expires))
    audit("signup_requested")

    # A send failure must not 500 the endpoint. Found by driving the real form: Resend rejected
    # an address and the whole request raised, after the row had already been written, leaving a
    # pending subscriber, a stack trace in the response, and signup down for as long as Resend
    # was unhappy. Reported honestly instead of claiming the mail is on its way, because the
    # visitor would otherwise be waiting on an inbox that will never receive. Retrying is safe:
    # the row already exists, and a second attempt reissues the token and sends again.
    try:
        send_verification_email(email, token)
    except Exception:
        db.rollback()
        audit("verification_send_failed")
        raise HTTPException(503, "We could not send the confirmation email. Please try again.")

    audit("verification_sent")
    return same_answer


@router.post("/subscribe/verify")
def subscribe_verify(body: TokenIn, request: Request, db: Session = Depends(get_session)):
    """Confirm an address. POST-only on purpose: a mail scanner's GET cannot opt anyone in."""
    if not body.token:
        return {"status": "invalid"}
    token_hash = hash_token(body.token)

    set_subscriber_context(
        db,
        actor_key=f"vtok:{token_hash}",
        ip_hash=hash_ip(_client_ip(request)),
        user_agent=request.headers.get("user-agent"),
    )
    subscriber = db.exec(
        select(Subscriber).where(Subscriber.verify_token_hash == token_hash)
    ).first()
    if subscriber is None:
        # Covers both a forged token and one already spent, since confirming clears the hash.
        return {"status": "invalid"}
    if subscriber.verify_expires_at and subscriber.verify_expires_at < datetime.utcnow():
        return {"status": "expired"}

    # Re-scope from the token to the row it identified, before clearing the token. Confirming
    # nulls verify_token_hash, so the updated row no longer matches `vtok:`, and the policy's
    # WITH CHECK would reject its own legitimate update. Switching to `sub:` is safe: the
    # session already proved knowledge of this row's token to locate it at all.
    set_subscriber_context(db, actor_key=f"sub:{subscriber.id}")

    subscriber.status = "confirmed"
    subscriber.confirmed_at = datetime.utcnow()
    subscriber.verify_token_hash = None  # single use
    subscriber.verify_expires_at = None
    email = subscriber.email
    subscriber_id = subscriber.id  # read before commit, which expires the row
    db.add(subscriber)
    db.commit()

    # The address is confirmed and committed by now, and the token is spent: failing the request here
    # would tell a subscriber it did not work, and the link could not be used again to retry.
    try:
        send_welcome_email(email, unsubscribe_token(subscriber_id))
    except Exception:
        logger.exception("welcome email failed after confirmation")
    return {"status": "confirmed"}


def _load_by_unsubscribe_token(db: Session, token: str, request: Request) -> Subscriber | None:
    subscriber_id = parse_unsubscribe_token(token)
    if subscriber_id is None:
        return None
    set_subscriber_context(
        db,
        actor_key=f"sub:{subscriber_id}",
        ip_hash=hash_ip(_client_ip(request)),
        user_agent=request.headers.get("user-agent"),
    )
    return db.get(Subscriber, subscriber_id)


@router.post("/unsubscribe")
def unsubscribe(request: Request, t: str = "", db: Session = Depends(get_session)):
    """Also the RFC 8058 List-Unsubscribe target.

    One endpoint serves both the page and the mail provider: the token is a query parameter and
    no body is required, so Gmail's `List-Unsubscribe=One-Click` form POST and the page's JSON
    POST both land here. Mail providers ignore the response body.
    """
    subscriber = _load_by_unsubscribe_token(db, t, request)
    if subscriber is None:
        return {"status": "invalid"}
    if subscriber.status == "unsubscribed":
        return {"status": "already_unsubscribed"}

    subscriber.status = "unsubscribed"
    db.add(subscriber)
    db.commit()
    return {"status": "unsubscribed"}


@router.post("/subscribe/resubscribe")
def resubscribe(request: Request, t: str = "", db: Session = Depends(get_session)):
    """Undo a misclicked unsubscribe in one tap.

    No re-verification: the signed token already proves control of the address, and it was
    proven once at confirmation. Requiring a second round trip would punish the mistake.
    """
    subscriber = _load_by_unsubscribe_token(db, t, request)
    if subscriber is None:
        return {"status": "invalid"}
    # Only an unsubscribe is undoable. Without this an old unsubscribe link revived a
    # bounced/complained address (terminal) or confirmed one that never verified (pending).
    if subscriber.status not in (SubscriberStatus.UNSUBSCRIBED, SubscriberStatus.CONFIRMED):
        return {"status": "invalid"}

    subscriber.status = "confirmed"
    subscriber.confirmed_at = subscriber.confirmed_at or datetime.utcnow()
    db.add(subscriber)
    db.commit()
    return {"status": "resubscribed"}


# Statuses that stop send_digest's WHERE status = 'confirmed' from ever selecting this address
# again, and stop /subscribe from silently reactivating it -- see the widened skip condition
# there. Not a full Subscriber.status enum: those two rows are the only ones this file writes.
_SUPPRESSING_STATUS = {"email.bounced": "bounced", "email.complained": "complained"}


@router.post("/webhooks/resend")
async def resend_webhook(request: Request, db: Session = Depends(get_session)):
    """Suppresses addresses Resend reports as hard-bounced or spam-complained.

    Without this, an address that stops working or complains keeps receiving every digest
    forever: nothing else in the system observes delivery outcomes. Repeatedly mailing a
    bounced/complained address is exactly what damages sender reputation for the whole domain.

    Signature must be checked against the RAW body -- `await request.body()`, not a Pydantic
    model, which would parse (and on re-serialization, potentially not byte-for-byte match what
    was signed). An unset secret or a bad signature means nothing here is trusted: 401, and the
    payload is never even parsed as JSON.
    """
    body = await request.body()
    if not verify_resend_webhook(
        body=body,
        svix_id=request.headers.get("svix-id", ""),
        svix_timestamp=request.headers.get("svix-timestamp", ""),
        svix_signature=request.headers.get("svix-signature", ""),
    ):
        raise HTTPException(401, "Invalid signature")

    payload = json.loads(body)
    new_status = _SUPPRESSING_STATUS.get(payload.get("type", ""))
    if new_status is None:
        # Every other event type (delivered/opened/clicked/...) is a genuine no-op, not an
        # error: Resend retries non-2xx responses, so an event we don't act on must still 200.
        return {"status": "ignored"}

    for raw_address in payload.get("data", {}).get("to", []):
        email = normalize_email(raw_address)
        if email is None:
            continue
        subscriber = db.exec(select(Subscriber).where(Subscriber.email == email)).first()
        if subscriber is None:
            continue  # not one of ours (an ad-hoc --to test send, e.g.) -- nothing to suppress
        subscriber.status = new_status
        db.add(subscriber)
    db.commit()
    return {"status": "processed"}


_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{3}$|^#[0-9a-fA-F]{6}$")


def _validate_hex_color(value: str, param: str) -> None:
    # email.py's _on_color returns the 3-digit "#fff" shorthand for white, alongside 6-digit
    # team-color hexes -- both are valid CSS/PIL colors, so both are accepted here.
    if not _HEX_COLOR_RE.match(value):
        raise HTTPException(422, f"{param} must be a #rgb or #rrggbb hex color, got {value!r}")


# Serves the dynamic (per-weekend text/color) chips email.py's render functions reference by URL
# -- see telogify/chipgen.py's module docstring for why this exists (Gmail's dark-mode CSS
# rewriting crushes bright team colors; a hosted image is immune). Every parameter is threaded
# straight through: email.py builds the URL with the SAME arguments it fed to
# chipgen.measure_text_chip for the <img width/height> attributes, so what's served here always
# matches what the email already told Gmail to expect the size of.
@router.get("/chip/text.png")
def chip_text_png(
    text: str, font_size: int, text_color: str,
    bg_color: str | None = None, border_radius: int = 0, letter_spacing_em: float = 0.0,
    padding_top: int = 0, padding_right: int = 0, padding_bottom: int = 0, padding_left: int = 0,
):
    _validate_hex_color(text_color, "text_color")
    if bg_color is not None:
        _validate_hex_color(bg_color, "bg_color")
    png = render_text_chip_png(
        text, font_size=font_size, text_color=text_color, bg_color=bg_color,
        padding=(padding_top, padding_right, padding_bottom, padding_left),
        border_radius=border_radius, letter_spacing_em=letter_spacing_em,
    )
    return Response(content=png, media_type="image/png")
