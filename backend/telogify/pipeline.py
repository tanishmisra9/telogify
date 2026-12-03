"""End-to-end weekend pipeline as a LangGraph: ingest -> analyze -> candidates -> insights.

State holds only primitives so checkpointing stays serializable; the live FastF1
WeekendData never leaves the ingest node. Each phase is idempotent (delete + reinsert),
and FastF1 caches raw data on disk, so re-running a weekend is safe and skips re-downloads.
"""

import logging
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from datetime import datetime
from typing import TypedDict

import fastf1
from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph
from sqlmodel import Session, select

from telogify.agent.graph import build_agent
from telogify.agent.llm import cache_usage_line
from telogify.agent.tools import _weekend_id
from telogify.agent.guardrails import flag_unsupported_claims, format_insight_validation_feedback
from telogify.agent.insights import (
    _content_text,
    _QUALI_REQUIRED_KEYS,
    _REQUIRED_KEYS,
    extract_trace,
    parse_insights,
    persist_insights,
)
from telogify.agent.prompts import PROMPT_VERSION, QUALI_SYSTEM_PROMPT, SPRINT_QUALI_SYSTEM_PROMPT
from telogify.agent.season_deployment import (
    generate_season_deployment_verdicts,
    persist_season_deployment,
)
from telogify.config import configured_llm_label
from telogify.agent.validation import validate_insights
from telogify.analysis.attribution import store_attributions
from telogify.analysis.candidates import compute_candidates
from telogify.analysis.constructor_index import build_constructor_index
from telogify.analysis.fingerprints import store_fingerprints
from telogify.analysis.schedule import completed_rounds, fetch_season_schedule
from telogify.analysis.season import build_season_accel_scatter
from telogify.db import engine
from telogify.ingest.accel_samples import store_accel_samples
from telogify.ingest.fastf1_cache import enable_cache
from telogify.ingest.loader import (
    WeekendData,
    list_weekend_sessions,
    load_race_for_backfill,
    load_weekend,
)
from telogify.ingest.quali_character import store_quali_character
from telogify.ingest.quali_trace import extract_quali_traces, qualifying_segments, store_quali_traces, write_quali_traces
from telogify.ingest.race_start import (
    Skipped,
    extract_race_start_detail,
    extract_restarts,
    has_restart_rows,
    has_timed_rows,
    should_write,
    store_race_start,
    write_race_restarts,
    write_race_start,
)
from telogify.ingest.deployment import store_deployment
from telogify.ingest.race_control import store_race_control
from telogify.ingest.results import (
    extract_results,
    race_results_complete,
    requires_complete_results,
    store_results,
)
from telogify.ingest.sectors import store_sector_bests
from telogify.ingest.stints import store_stints
from telogify.ingest.straights import store_straights
from telogify.ingest.top_speeds import extract_lap_top_speeds, store_lap_top_speeds, write_lap_top_speeds
from telogify.models import Insight, QualiInsight, RaceWeekend, SessionResult
from telogify.models import Session as SessionModel

logger = logging.getLogger("telogify.insights")

REGEN_BATCHES = ("race", "quali", "sprint-quali")
_REGEN_SESSION = {"race": "R", "quali": "Q", "sprint-quali": "SQ"}


class PipelineState(TypedDict, total=False):
    year: int
    round: int
    weekend_id: int
    session_types: list[str]
    new_session_types: list[str]
    held_back: list[str]
    force: bool
    insight_count: int
    quali_insight_count: int
    sprint_quali_insight_count: int


def _ingest(state: PipelineState) -> dict:
    with Session(engine) as db:
        data = load_weekend(
            state["year"], state["round"], db, force=state.get("force", False)
        )
        store_straights(data, db)
        store_stints(data, db)
        store_results(data, db)
        store_fingerprints(data, db)
        store_sector_bests(data, db)
        store_quali_character(data, db)
        store_quali_traces(data, db)
        store_race_control(data, db)
        store_deployment(data, db)
        store_accel_samples(data, db)
        store_race_start(data, db)
        store_lap_top_speeds(data, db)
        # session_types is the full current DB state (sessions can now be skipped as
        # already-ingested, so data.sessions alone no longer reflects "everything ingested so
        # far"); new_session_types is just what THIS call actually (re)loaded, needed only to
        # gate season-deployment regeneration on "a race was newly ingested this run".
        session_types = _ingested_session_types(db, data.weekend.id)
        return {
            "weekend_id": data.weekend.id,
            "session_types": sorted(session_types),
            "new_session_types": sorted(data.sessions),
            "held_back": sorted(data.held_back),
        }


def _has_quali_or_race(state: PipelineState) -> bool:
    session_types = state.get("session_types", ())
    # SQ included: candidates must be mined on a sprint Friday (FP1+SQ, no Q/R yet) or the
    # sprint qualifying agent has no findings to pick from.
    return "Q" in session_types or "SQ" in session_types or "R" in session_types


def _analyze(state: PipelineState) -> dict:
    if not _has_quali_or_race(state):
        return {}
    with Session(engine) as db:
        store_attributions(state["weekend_id"], db)
        build_constructor_index(state["weekend_id"], db)
    return {}


def _candidates(state: PipelineState) -> dict:
    if not _has_quali_or_race(state):
        return {}
    with Session(engine) as db:
        compute_candidates(state["weekend_id"], db)
    return {}


def _ingested_session_types(db: Session, weekend_id: int) -> set[str]:
    rows = db.exec(select(SessionModel).where(SessionModel.weekend_id == weekend_id)).all()
    return {r.session_type for r in rows}


def _has_existing(db: Session, weekend_id: int, model: type, session_type: str | None = None) -> bool:
    query = select(model).where(model.weekend_id == weekend_id)
    if session_type is not None:
        query = query.where(model.session_type == session_type)
    return db.exec(query).first() is not None


_MAX_INSIGHT_ATTEMPTS = 3


def _flag_all(insights: list[dict]) -> dict[int, list[str]]:
    """Flag each insight independently so feedback can name exactly which slot is bad."""
    flagged = {}
    for i, ins in enumerate(insights, start=1):
        text = f"{ins.get('header', '')} {ins.get('explanation_web', '')} {ins.get('explanation_email', '')}"
        phrases = flag_unsupported_claims(text)
        if phrases:
            flagged[i] = phrases
    return flagged


def _merge_flags(*maps: dict[int, list[str]]) -> dict[int, list[str]]:
    merged: dict[int, list[str]] = {}
    for m in maps:
        for slot, issues in m.items():
            merged.setdefault(slot, []).extend(issues)
    return merged


def _insights(
    state: PipelineState,
    agent_runner,
    *,
    count: int = 3,
    model: type = Insight,
    required_keys: tuple[str, ...] = _REQUIRED_KEYS,
    result_key: str = "insight_count",
    allow_qualifying_only: bool = False,
    session_type: str | None = None,
) -> dict:
    """Generate `count` insights, rejecting and re-prompting on any guardrail violation.
    Nothing is persisted, and the pipeline fails loud, unless a clean set is produced within
    _MAX_INSIGHT_ATTEMPTS: shipping a fabricated claim is worse than shipping nothing."""
    feedback = None
    flagged: dict[int, list[str]] = {}
    parse_failures = 0
    last_parse_error: str | None = None
    for _attempt in range(1, _MAX_INSIGHT_ATTEMPTS + 1):
        messages = agent_runner(state["year"], state["round"], feedback=feedback)
        final = _content_text(messages[-1].content)
        try:
            insights = parse_insights(final, count=count, required_keys=required_keys)
        except ValueError as e:
            parse_failures += 1
            last_parse_error = str(e)
            # Malformed output (bad JSON, extra prose, wrong shape) is retryable, not fatal:
            # feed the error back and let the agent re-emit rather than crashing the run.
            feedback = (
                f"Your last message could not be parsed ({e}). Your final message must "
                f"contain a raw JSON array of exactly {count} objects with keys "
                f"{', '.join(required_keys)}. Do not wrap the array in Markdown backticks or "
                "add conversational filler."
            )
            continue
        trace = extract_trace(messages)
        flagged = _merge_flags(
            _flag_all(insights),
            validate_insights(insights, trace, allow_qualifying_only=allow_qualifying_only),
        )
        if not flagged:
            trace = extract_trace(messages)
            with Session(engine) as db:
                rows = persist_insights(
                    state["weekend_id"],
                    insights,
                    trace,
                    db,
                    model=model,
                    count=count,
                    model_used=configured_llm_label(),
                    prompt_version=PROMPT_VERSION,
                    session_type=session_type,
                )
            return {result_key: len(rows)}
        for slot in flagged:
            ins = insights[slot - 1]
            logger.info("slot %d header: %r", slot, ins.get("header"))
            logger.info("slot %d body: %r", slot, ins.get("explanation_web"))
        deployment_calls = [e for e in trace if e.get("tool") == "get_deployment"]
        if deployment_calls:
            logger.info(
                "get_deployment calls: %r",
                [(c.get("args"), str(c.get("result"))[:300]) for c in deployment_calls],
            )
        logger.info(
            "%s round %s attempt %d rejected: %s", state["year"], state["round"], _attempt, flagged
        )
        feedback = format_insight_validation_feedback(flagged)
    if parse_failures == _MAX_INSIGHT_ATTEMPTS and not flagged:
        raise RuntimeError(
            f"Insight agent failed to produce parseable JSON after {_MAX_INSIGHT_ATTEMPTS} "
            f"attempts for {state['year']} round {state['round']}: {last_parse_error}"
        )
    raise RuntimeError(
        f"Insight agent kept producing unsupported claims after {_MAX_INSIGHT_ATTEMPTS} "
        f"attempts for {state['year']} round {state['round']}: {flagged}"
    )


def _quali_insights(state: PipelineState, agent_runner) -> dict:
    """The 2 main-qualifying car-character insights: same hard gate as `_insights`, targeting
    QualiInsight instead of Insight."""
    return _insights(
        state,
        agent_runner,
        count=2,
        model=QualiInsight,
        required_keys=_QUALI_REQUIRED_KEYS,
        result_key="quali_insight_count",
        allow_qualifying_only=True,
        session_type="Q",
    )


def _sprint_quali_insights(state: PipelineState, agent_runner) -> dict:
    """The 2 sprint-qualifying car-character insights: same shape as `_quali_insights`, scoped
    to QualiInsight rows with session_type="SQ" so it never collides with the main-Q batch."""
    return _insights(
        state,
        agent_runner,
        count=2,
        model=QualiInsight,
        required_keys=_QUALI_REQUIRED_KEYS,
        result_key="sprint_quali_insight_count",
        allow_qualifying_only=True,
        session_type="SQ",
    )


def _season_deployment(state: PipelineState) -> dict:
    """Regenerate the season deployment section's LLM verdicts once this weekend's race has been
    ingested, same trigger as `_insights` ("R" in session_types) since both need the race session's
    data (accel samples). Mirrors `run-season-deployment`'s CLI body; failure raises (same
    hard-gate philosophy as `_insights` and `generate_season_deployment_verdicts` itself), so a bad
    weekend run surfaces immediately instead of leaving stale season verdicts silently in place."""
    with Session(engine) as db:
        scatter = build_season_accel_scatter(state["year"], db)
        verdicts, metrics = generate_season_deployment_verdicts(scatter)
        if not verdicts:
            return {}
        persist_season_deployment(state["year"], verdicts, metrics, db)
    return {}


def _default_agent_runner(year: int, round: int, feedback: str | None = None) -> list:
    agent = build_agent(year, round)
    task = f"Write the 3 insights for {year} round {round}."
    if feedback:
        task = f"{task}\n\n{feedback}"
    result = agent.invoke(
        {"messages": [("user", task)]},
        config={"configurable": {"thread_id": f"agent-{year}-{round}"}},
    )
    logger.info(cache_usage_line(result["messages"]))
    return result["messages"]


def _default_quali_agent_runner(year: int, round: int, feedback: str | None = None) -> list:
    agent = build_agent(year, round, system_prompt=QUALI_SYSTEM_PROMPT, quali_session="Q")
    task = f"Write the 2 qualifying car-character insights for {year} round {round}."
    if feedback:
        task = f"{task}\n\n{feedback}"
    result = agent.invoke(
        {"messages": [("user", task)]},
        config={"configurable": {"thread_id": f"quali-agent-{year}-{round}"}},
    )
    logger.info(cache_usage_line(result["messages"]))
    return result["messages"]


def _default_sprint_quali_agent_runner(year: int, round: int, feedback: str | None = None) -> list:
    agent = build_agent(year, round, system_prompt=SPRINT_QUALI_SYSTEM_PROMPT, quali_session="SQ")
    task = f"Write the 2 sprint qualifying car-character insights for {year} round {round}."
    if feedback:
        task = f"{task}\n\n{feedback}"
    result = agent.invoke(
        {"messages": [("user", task)]},
        config={"configurable": {"thread_id": f"sprint-quali-agent-{year}-{round}"}},
    )
    logger.info(cache_usage_line(result["messages"]))
    return result["messages"]


def _needs_generation(state: PipelineState, model: type, session_type: str | None = None) -> bool:
    """Whether an insight batch should (re)generate: forced, or none persisted yet. Without this,
    a recurring caller (e.g. a cron) would re-spend an LLM call every tick for a round that's
    already fully done. `session_type` scopes the existing-check for models sharing a table
    across sessions (QualiInsight's "Q" vs "SQ" batches)."""
    if state.get("force"):
        return True
    with Session(engine) as db:
        return not _has_existing(db, state["weekend_id"], model, session_type=session_type)


def build_pipeline(agent_runner, quali_agent_runner, sprint_quali_agent_runner):
    g = StateGraph(PipelineState)
    g.add_node("ingest", _ingest)
    g.add_node("analyze", _analyze)
    g.add_node("candidates", _candidates)
    g.add_node(
        "insights",
        lambda s: (
            _insights(s, agent_runner)
            if "R" in s.get("session_types", ()) and _needs_generation(s, Insight)
            else {}
        ),
    )
    g.add_node(
        "quali_insights",
        lambda s: (
            _quali_insights(s, quali_agent_runner)
            if "Q" in s.get("session_types", ()) and _needs_generation(s, QualiInsight, "Q")
            else {}
        ),
    )
    g.add_node(
        "sprint_quali_insights",
        lambda s: (
            _sprint_quali_insights(s, sprint_quali_agent_runner)
            if "SQ" in s.get("session_types", ()) and _needs_generation(s, QualiInsight, "SQ")
            else {}
        ),
    )
    g.add_node(
        "season_deployment",
        # Gated on the race being newly ingested THIS run (or force), not just "R" ever having
        # been ingested -- otherwise this would regenerate the season-wide verdicts on every
        # repeat tick for an already-fully-ingested round, with nothing new to reflect.
        lambda s: _season_deployment(s) if s.get("force") or "R" in s.get("new_session_types", ()) else {},
    )
    g.add_edge(START, "ingest")
    g.add_edge("ingest", "analyze")
    g.add_edge("analyze", "candidates")
    g.add_edge("candidates", "insights")
    g.add_edge("insights", "quali_insights")
    g.add_edge("quali_insights", "sprint_quali_insights")
    g.add_edge("sprint_quali_insights", "season_deployment")
    g.add_edge("season_deployment", END)
    return g.compile(checkpointer=MemorySaver())


def run_weekend(
    year: int,
    round: int,
    agent_runner=None,
    quali_agent_runner=None,
    force: bool = False,
    sprint_quali_agent_runner=None,
) -> PipelineState:
    """`force` bypasses every skip guard: already-ingested sessions are re-fetched and re-run,
    and already-persisted insight batches / season-deployment verdicts regenerate regardless.
    Default (force=False) is cron-safe: repeat calls for an unchanged round do nothing."""
    pipeline = build_pipeline(
        agent_runner or _default_agent_runner,
        quali_agent_runner or _default_quali_agent_runner,
        sprint_quali_agent_runner or _default_sprint_quali_agent_runner,
    )
    return pipeline.invoke(
        {"year": year, "round": round, "force": force},
        config={"configurable": {"thread_id": f"weekend-{year}-{round}"}},
    )


def run_ingest(year: int, round: int) -> PipelineState:
    """Ingest-only entry point: re-run the FastF1 ingest node for one weekend, with no
    analysis, no candidates, and no LLM call (zero API spend). Every extractor is idempotent
    (delete + reinsert per session) and FastF1's disk cache makes re-runs CPU-bound, so this
    is the cheap path after an ingest extractor changes. Always forces a full re-ingest (unlike
    run_weekend's default) -- that's the whole point of this command, re-running deliberately
    after an extractor changed, not something a cron would call repeatedly."""
    state: PipelineState = {"year": year, "round": round, "force": True}
    return {**state, **_ingest(state)}


@dataclass
class RefreshOutcome:
    code: str
    refreshed: bool  # rows were (or, in a dry run, would be) rewritten
    detail: str
    changes: list[str] = field(default_factory=list)  # e.g. "LEC P17 -> P4"


def _position_changes(db: Session, weekend_id: int, code: str, new_rows) -> list[str]:
    session_id = db.exec(
        select(SessionModel.id).where(
            SessionModel.weekend_id == weekend_id, SessionModel.session_type == code
        )
    ).first()
    stored = {
        r.driver: r.position
        for r in db.exec(select(SessionResult).where(SessionResult.session_id == session_id)).all()
    }
    new = {r.driver: r.position for r in new_rows}
    # Both directions: store_results rewrites the whole session, so a dry run must also show a
    # stored driver that is absent from the official table (it would disappear).
    changes = [
        f"{d} P{stored[d]} -> P{p}" if d in stored else f"{d} (not stored) -> P{p}"
        for d, p in new.items()
        if d not in stored or stored[d] != p
    ]
    changes += [f"{d} P{p} -> (not in official results)" for d, p in stored.items() if d not in new]
    return changes


def run_refresh_results(year: int, round: int, dry_run: bool = False) -> list[RefreshOutcome]:
    """Results-only repair for a round whose race was ingested from FastF1's degraded results
    (position-only, ignoring post-race classification; see loader._results_ready). Re-fetches
    just each already-ingested race-like session's results and rewrites only its SessionResult
    rows -- unlike `run_ingest`, which force re-runs every extractor and could silently shift
    data that published insights were built from. An upstream table that is still incomplete is
    never written (it would just replace one degraded copy with another). Fails loud (no
    swallowing): this is a manual tool, not the unattended poll. Two phases: every network
    fetch and extraction happens before the first write, so a failure on a later session of a
    sprint weekend can't leave an earlier one already rewritten."""
    outcomes: list[RefreshOutcome] = []
    with Session(engine) as db:
        weekend_id = _weekend_id(db, year, round)
        if weekend_id is None:
            raise RuntimeError(f"No ingested weekend for {year} round {round}. Run run-weekend first.")
        # After the cheap local check above, so an un-ingested round fails fast without a
        # network call.
        enable_cache()
        event = fastf1.get_event(year, round)
        weekend = db.get(RaceWeekend, weekend_id)
        ingested = _ingested_session_types(db, weekend_id)
        # Phase 1: fetch + extract everything (no writes). ses is None for an incomplete table.
        plan: list[tuple[str, object, list[str]]] = []
        for code, name in list_weekend_sessions(event):
            if code not in ingested or not requires_complete_results(name):
                continue
            ses = fastf1.get_session(year, round, name)
            # laps (no telemetry): a lapped car's gap to the leader comes from the lap-end timestamps
            ses.load(laps=True, telemetry=False, weather=False, messages=False)
            if not race_results_complete(ses.results):
                plan.append((code, None, []))
                continue
            plan.append((code, ses, _position_changes(db, weekend_id, code, extract_results(ses))))        # Phase 2: write.
        for code, ses, changes in plan:
            if ses is None:
                outcomes.append(
                    RefreshOutcome(code, False, "upstream results still incomplete; nothing written")
                )
                continue
            if not dry_run:
                store_results(WeekendData(weekend=weekend, sessions={code: ses}), db)
            outcomes.append(
                RefreshOutcome(code, True, "would rewrite" if dry_run else "rewritten", changes)
            )
    return outcomes


def run_refresh_race_start(
    year: int, round: int, dry_run: bool = False
) -> tuple[dict[str, dict], Skipped, list[dict[str, dict]]] | None:
    """Race-start-only backfill for an already-ingested round: re-fetches just the race's
    laps/telemetry (FastF1, then OpenF1 as in a normal ingest) and rewrites only its RaceStart,
    RaceStartSkip and RaceRestart rows, so published insights and every other table are untouched.
    Returns `(rows, skipped, restarts)` (what was, or with `dry_run` would be, written), or None when the read has
    nothing worth storing (see `should_write`: no telemetry, or a failed read), in which case
    nothing is written. Everything is fetched and extracted before the first write."""
    with Session(engine) as db:
        weekend_id = _weekend_id(db, year, round)
        if weekend_id is None or "R" not in _ingested_session_types(db, weekend_id):
            raise RuntimeError(f"Race not ingested for {year} round {round}. Run run-weekend first.")
        ses = load_race_for_backfill(year, round)
        if ses is None:
            return None
        found, skipped = extract_race_start_detail(ses)
        race = db.exec(
            select(SessionModel).where(SessionModel.weekend_id == weekend_id, SessionModel.session_type == "R")
        ).first()
        if not should_write(found, skipped, has_timed_rows(db, race.id)):
            return None  # a failed or degraded read must never replace an earlier good one
        restarts: list[dict[str, dict]] = []
        if found:  # restarts are searched from the original start: no measured start, nothing to anchor them to
            try:
                restarts = extract_restarts(ses)
            except Exception:  # noqa: BLE001 - optional table: the original start must still be written
                logger.warning("restart extraction failed for %s round %s; keeping existing rows", year, round, exc_info=True)
        if not dry_run:
            write_race_start(db, race.id, found, skipped)  # reuse the read above: no second extraction
            if restarts or not has_restart_rows(db, race.id):  # never wipe good restarts with an empty read
                write_race_restarts(db, race.id, restarts)
            db.commit()
        return found, skipped, restarts


def run_refresh_top_speeds(year: int, round: int, dry_run: bool = False) -> list[dict] | None:
    """Top-speeds-only backfill for an already-ingested round: re-fetches just the race (as
    `run_refresh_race_start` does) and rewrites only its LapTopSpeed rows. Returns the rows (written, or
    with `dry_run` that would be), or None when the read has none, in which case nothing is written."""
    with Session(engine) as db:
        weekend_id = _weekend_id(db, year, round)
        if weekend_id is None or "R" not in _ingested_session_types(db, weekend_id):
            raise RuntimeError(f"Race not ingested for {year} round {round}. Run run-weekend first.")
        ses = load_race_for_backfill(year, round)
        rows = extract_lap_top_speeds(ses) if ses is not None else []
        if not rows:
            return None  # never replace stored rows with an empty read
        if not dry_run:
            race = db.exec(
                select(SessionModel).where(SessionModel.weekend_id == weekend_id, SessionModel.session_type == "R")
            ).first()
            write_lap_top_speeds(db, race.id, rows)
            db.commit()
        return rows


def run_refresh_quali_traces(year: int, round: int, dry_run: bool = False) -> dict[str, dict]:
    """QualiTrace-only backfill ("The fight to pole") for each ingested qualifying session (Q, SQ) of a round:
    re-fetches just that session and rewrites only its trace rows. Returns {code: traces} for the sessions
    that read usable traces (written, or with `dry_run` that would be); a session whose read is empty,
    or can't be split into qualifying segments (OpenF1), keeps its stored rows."""
    out: dict[str, dict] = {}
    with Session(engine) as db:
        weekend_id = _weekend_id(db, year, round)
        if weekend_id is None:
            raise RuntimeError(f"{year} round {round} is not ingested. Run run-weekend first.")
        for code in ("Q", "SQ"):
            row = db.exec(
                select(SessionModel).where(SessionModel.weekend_id == weekend_id, SessionModel.session_type == code)
            ).first()
            if row is None:
                continue
            ses = load_race_for_backfill(year, round, code=code)
            traces, grid = extract_quali_traces(ses) if ses is not None else ({}, [])
            if not traces or not qualifying_segments(ses):
                continue  # never replace stored rows with an empty or fallback read
            out[code] = traces
            if not dry_run:
                write_quali_traces(db, row.id, ses, traces, grid)
                db.commit()
    return out


@dataclass
class RoundResult:
    round: int
    ok: bool
    insight_count: int = 0
    quali_insight_count: int = 0
    sprint_quali_insight_count: int = 0
    error: str | None = None


@dataclass
class SeasonRunResult:
    year: int
    rounds: list[int]
    results: list[RoundResult] = field(default_factory=list)


def season_rounds(year: int, *, now: datetime | None = None) -> list[int]:
    """Completed round numbers for a season (race session date on or before `now`)."""
    when = now or datetime.utcnow()
    return completed_rounds(fetch_season_schedule(year), when)


def run_season(
    year: int,
    agent_runner=None,
    *,
    quali_agent_runner=None,
    sprint_quali_agent_runner=None,
    now: datetime | None = None,
    continue_on_error: bool = True,
    force: bool = False,
    on_round_start: Callable[[int, int, int], None] | None = None,
    on_round_complete: Callable[[RoundResult, int, int], None] | None = None,
) -> SeasonRunResult:
    """Run the full pipeline for every completed round in a season."""
    rounds = season_rounds(year, now=now)
    outcome = SeasonRunResult(year=year, rounds=rounds)
    total = len(rounds)
    for i, rnd in enumerate(rounds, start=1):
        if on_round_start:
            on_round_start(rnd, i, total)
        try:
            state = run_weekend(
                year,
                rnd,
                agent_runner=agent_runner,
                quali_agent_runner=quali_agent_runner,
                sprint_quali_agent_runner=sprint_quali_agent_runner,
                force=force,
            )
            result = RoundResult(
                round=rnd,
                ok=True,
                insight_count=state.get("insight_count", 0),
                quali_insight_count=state.get("quali_insight_count", 0),
                sprint_quali_insight_count=state.get("sprint_quali_insight_count", 0),
            )
        except Exception as exc:
            result = RoundResult(round=rnd, ok=False, error=str(exc))
        outcome.results.append(result)
        if on_round_complete:
            on_round_complete(result, i, total)
        if not result.ok and not continue_on_error:
            break
    return outcome


def run_insights_season(
    year: int,
    agent_runner=None,
    *,
    quali_agent_runner=None,
    sprint_quali_agent_runner=None,
    now: datetime | None = None,
    continue_on_error: bool = True,
    max_workers: int = 4,
    force: bool = False,
    on_round_start: Callable[[int, int, int], None] | None = None,
    on_round_complete: Callable[[RoundResult, int, int], None] | None = None,
) -> SeasonRunResult:
    """Regenerate insights for every completed round in a season (LLM only, no FastF1 ingest).

    Rounds are independent (own DB rows, own Session), so they run on a thread pool of
    `max_workers` to overlap the LLM latency that dominates each round. `on_round_complete`
    fires in completion order (its index is a done-counter, not the round position); results
    are sorted back to round order before returning.
    """
    rounds = season_rounds(year, now=now)
    outcome = SeasonRunResult(year=year, rounds=rounds)
    total = len(rounds)
    if not rounds:
        return outcome

    def _work(rnd: int, index: int) -> RoundResult:
        if on_round_start:
            on_round_start(rnd, index, total)
        try:
            state = regen_insights(
                year,
                rnd,
                agent_runner=agent_runner,
                quali_agent_runner=quali_agent_runner,
                sprint_quali_agent_runner=sprint_quali_agent_runner,
                force=force,
            )
            return RoundResult(
                round=rnd,
                ok=True,
                insight_count=state.get("insight_count", 0),
                quali_insight_count=state.get("quali_insight_count", 0),
                sprint_quali_insight_count=state.get("sprint_quali_insight_count", 0),
            )
        except Exception as exc:
            return RoundResult(round=rnd, ok=False, error=str(exc))

    with ThreadPoolExecutor(max_workers=max(1, min(max_workers, total))) as pool:
        futures = {pool.submit(_work, rnd, i): rnd for i, rnd in enumerate(rounds, start=1)}
        done = 0
        for fut in as_completed(futures):
            result = fut.result()
            done += 1
            outcome.results.append(result)
            if on_round_complete:
                on_round_complete(result, done, total)
            if not result.ok and not continue_on_error:
                for pending in futures:
                    pending.cancel()
                break

    outcome.results.sort(key=lambda r: r.round)
    return outcome


def regen_insights(
    year: int,
    round: int,
    agent_runner=None,
    quali_agent_runner=None,
    force: bool = False,
    sprint_quali_agent_runner=None,
    only: str | None = None,
) -> dict:
    """Regenerate whichever of the 3 race insights / 2 qualifying insights / 2 sprint
    qualifying insights the ingested data supports, from already-ingested data: recompute
    candidates (so a scoring change shows) and re-run the relevant agent(s). Skips FastF1
    ingest and analysis, whose inputs haven't changed, so there is no re-download and no cost
    beyond the agents themselves.

    Race insights only run once the race session is ingested; qualifying insights only run once
    the qualifying session is ingested (mid-weekend, that may be all there is yet); sprint
    qualifying insights only run once SQ is ingested. If none of Q/SQ/R is ingested, there is
    nothing to regenerate and this raises loud rather than silently doing nothing. If any batch
    fails its guardrail/validation gate, the RuntimeError propagates even though other batches
    already persisted this run: each insight batch is its own hard gate, same "never ship a
    fabricated claim" rule.

    Each batch also skips regenerating (no LLM call at all) if it's already persisted, unless
    `force` -- same cron-safety reasoning as run_weekend's default: a recurring caller shouldn't
    re-spend an LLM call every tick for a round that hasn't changed since it was last generated.

    `only` ("race" | "quali" | "sprint-quali") restricts regeneration to that one batch, so
    `force=True, only="race"` redoes the race insights without also re-spending on (and
    replacing) qualifying batches that were never wrong."""
    if only is not None and only not in REGEN_BATCHES:
        raise ValueError(f"only must be one of {REGEN_BATCHES}, got {only!r}")
    runner = agent_runner or _default_agent_runner
    quali_runner = quali_agent_runner or _default_quali_agent_runner
    sprint_quali_runner = sprint_quali_agent_runner or _default_sprint_quali_agent_runner
    with Session(engine) as db:
        weekend_id = _weekend_id(db, year, round)
        if weekend_id is None:
            raise RuntimeError(
                f"No ingested weekend for {year} round {round}. Run run-weekend first."
            )
        session_types = _ingested_session_types(db, weekend_id)
        if "Q" not in session_types and "SQ" not in session_types and "R" not in session_types:
            raise RuntimeError(
                f"{year} round {round} has no qualifying or race data ingested yet; "
                "nothing to regenerate insights from. Run run-weekend once a session has "
                "completed."
            )
        if only is not None and _REGEN_SESSION[only] not in session_types:
            # An explicit request that can't run is an error, not a quiet "persisted 0".
            raise RuntimeError(
                f"{year} round {round} has no {_REGEN_SESSION[only]} session ingested, so "
                f"--only {only} has nothing to regenerate."
            )
        compute_candidates(weekend_id, db)
        needs_race = force or not _has_existing(db, weekend_id, Insight)
        needs_quali = force or not _has_existing(db, weekend_id, QualiInsight, session_type="Q")
        needs_sprint_quali = force or not _has_existing(
            db, weekend_id, QualiInsight, session_type="SQ"
        )
    state: PipelineState = {"year": year, "round": round, "weekend_id": weekend_id}
    result: dict = {"session_types": sorted(session_types)}
    if "R" in session_types and needs_race and only in (None, "race"):
        result.update(_insights(state, runner))
    if "Q" in session_types and needs_quali and only in (None, "quali"):
        result.update(_quali_insights(state, quali_runner))
    if "SQ" in session_types and needs_sprint_quali and only in (None, "sprint-quali"):
        result.update(_sprint_quali_insights(state, sprint_quali_runner))
    return result
