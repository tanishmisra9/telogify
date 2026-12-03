"""Telogify CLI. Manual triggers only (no scheduler)."""

import logging
import signal
import statistics
import time
from datetime import datetime, timedelta

import typer
from rich.console import Console
from rich.markup import escape
from rich.panel import Panel
from rich.status import Status
from rich.table import Table

from telogify.pipeline import RoundResult

# Plain "%(message)s" so pipeline.logger's insight-retry diagnostics print exactly as they
# did as bare print()s; the entry point is telogify.cli:app (see pyproject.toml), not
# __main__, so this must run at import time to take effect for the installed command.
logging.basicConfig(level=logging.INFO, format="%(message)s")

# `telogify poll`'s wall-clock cap. Sized for a HANG, not a slow-but-real run: with no
# FASTF1_CACHE volume every run is cold, and a cold sprint weekend is 5 sessions, so a
# legitimate run can plausibly reach 45-75 min.
_POLL_TIMEOUT_S = 90 * 60


class _PollTimeout(BaseException):
    """Deliberately BaseException, NOT Exception: FastF1's `@soft_exceptions` (and our own
    ingest extractors) catch `except Exception` broadly, which would silently swallow an
    Exception-derived alarm and let the wrapped call return normally -- i.e. the cap would
    become invisible rather than merely ineffective, restoring the exact indefinite-hang
    scenario it exists to prevent. Verified empirically that a BaseException subclass escapes
    `@soft_exceptions` cleanly and that neither `fastf1/` nor `telogify/` catches
    `BaseException` or uses a bare `except:` anywhere."""


def _raise_poll_timeout(signum, frame) -> None:
    raise _PollTimeout(f"telogify poll exceeded its {_POLL_TIMEOUT_S}s hard cap")


app = typer.Typer(
    add_completion=False,
    help="Telogify: 3 quantified telemetry insights per F1 race weekend.",
)
console = Console(highlight=False)


def _format_elapsed(seconds: float) -> str:
    if seconds >= 60:
        minutes, rest = divmod(seconds, 60)
        return f"{int(minutes)}m {rest:.1f}s"
    return f"{seconds:.1f}s"


# Keyed by round number, so concurrent per-round writes (run-insights' thread pool) never
# collide. Spinners (_round_statuses) are only used by the sequential run-weekend path; rich's
# Live can't render several at once, so run-insights uses _on_round_start_line instead.
_round_start_times: dict[int, float] = {}
_round_elapsed: dict[int, str] = {}
_round_statuses: dict[int, Status] = {}


def _on_round_start(round: int, index: int, total: int) -> None:
    _round_start_times[round] = time.monotonic()
    status = console.status(f"[bold cyan]round {round} ({index}/{total}): running...[/bold cyan]")
    status.start()
    _round_statuses[round] = status


def _on_round_start_line(round: int, index: int, total: int) -> None:
    """Spinner-free start for the parallel run-insights pool (concurrent spinners can't coexist)."""
    _round_start_times[round] = time.monotonic()
    console.print(f"  [cyan]→[/cyan] round [bold]{round}[/bold] running...")


def _on_round_complete(result: RoundResult, index: int, total: int) -> None:
    status = _round_statuses.pop(result.round, None)
    if status is not None:
        status.stop()
    started = _round_start_times.pop(result.round, None)
    elapsed = _format_elapsed(time.monotonic() - started) if started is not None else "?"
    _round_elapsed[result.round] = elapsed
    if result.ok:
        console.print(
            f"  [green]✓[/green] round [bold]{result.round}[/bold] ({index}/{total}): "
            f"[bold]{result.insight_count}[/bold] insight(s), "
            f"[bold]{result.quali_insight_count}[/bold] qualifying insight(s), "
            f"[bold]{result.sprint_quali_insight_count}[/bold] sprint qualifying insight(s) "
            f"persisted [dim]({elapsed})[/dim]"
        )
    else:
        console.print(
            f"  [red]✗[/red] round [bold]{result.round}[/bold] ({index}/{total}): "
            f"[red]failed[/red] [dim]({elapsed})[/dim] - {escape(result.error or '')}"
        )


def _print_failures(failed: list[tuple[int, str]]) -> None:
    """failed: [(round, error), ...]. Shared tail for every season-loop summary."""
    console.print()
    console.print("[bold red]Failures:[/bold red]")
    for round_number, error in failed:
        console.print(f"  [bold]R{round_number}[/bold]: {escape(error)}")
    console.print(f"\n[red]{len(failed)} round(s) failed.[/red]")


def _echo_llm_model() -> None:
    from telogify.config import configured_llm_label

    console.print(f"[bold]Model:[/bold] [cyan]{escape(configured_llm_label())}[/cyan]")


def _echo_no_completed_rounds(year: int) -> None:
    console.print(f"[yellow]No completed rounds found for {year}.[/yellow]")


def _echo_dry_run_rounds(year: int, rounds: list[int]) -> None:
    round_list = ", ".join(str(r) for r in rounds)
    console.print(
        f"[bold]{year}[/bold] completed rounds [dim]({len(rounds)})[/dim]: [cyan]{round_list}[/cyan]"
    )


def _echo_season_final_summary(summary) -> None:
    """Aggregate summary, as a table, after all rounds have been logged live."""
    console.print()
    table = Table(title="Summary")
    table.add_column("Round", justify="right")
    table.add_column("Status")
    table.add_column("Insights", justify="right")
    table.add_column("Qualifying", justify="right")
    table.add_column("Sprint Qualifying", justify="right")
    table.add_column("Time", justify="right")

    failed: list[tuple[int, str]] = []
    for result in summary.results:
        elapsed = _round_elapsed.pop(result.round, "?")
        if result.ok:
            table.add_row(
                str(result.round), "[green]OK[/green]",
                str(result.insight_count), str(result.quali_insight_count),
                str(result.sprint_quali_insight_count), elapsed,
            )
        else:
            table.add_row(str(result.round), "[red]FAILED[/red]", "-", "-", "-", elapsed)
            failed.append((result.round, result.error or ""))
    console.print(table)

    if failed:
        _print_failures(failed)
        raise typer.Exit(code=1)

    console.print(f"\n[green]Done:[/green] {len(summary.results)} round(s) completed.")


def _report_insights_done(state: dict, elapsed: str) -> None:
    insight_count = state.get("insight_count", 0)
    quali_insight_count = state.get("quali_insight_count", 0)
    sprint_quali_insight_count = state.get("sprint_quali_insight_count", 0)
    console.print(
        f"[green]Done:[/green] persisted [bold]{insight_count}[/bold] insights, "
        f"[bold]{quali_insight_count}[/bold] qualifying insights, "
        f"[bold]{sprint_quali_insight_count}[/bold] sprint qualifying insights [dim]({elapsed})[/dim]."
    )
    session_types = state.get("session_types")
    # Zero counts are ambiguous on their own: they also mean "already fully generated on a
    # prior call, nothing new to do" (the pipeline's insights/quali_insights/
    # sprint_quali_insights graph nodes short-circuit to {} in that case, so the key is simply
    # never set -- not a sign anything is actually pending). Only genuinely "still in
    # progress" once none of R/Q/SQ -- the sessions that gate generation -- has been ingested
    # at all.
    held_back = state.get("held_back")
    if held_back:
        # A finished session that was deliberately not ingested (FastF1's results incomplete),
        # which "still in progress" would misdescribe: say what happened and how to override.
        console.print(
            f"[yellow]Held back: {', '.join(held_back)}[/yellow] finished, but FastF1's results "
            "are incomplete, so it was not ingested (nothing generated from it). The poll retries "
            "automatically. --force would ingest the incomplete table anyway (wrong finishing "
            "order, and it re-runs everything); if you do, repair it afterwards with "
            "`refresh-results` once FastF1 has the full results."
        )
    elif (
        insight_count == 0
        and quali_insight_count == 0
        and sprint_quali_insight_count == 0
        and session_types
        and "R" not in session_types
        and "Q" not in session_types
        and "SQ" not in session_types
    ):
        console.print(
            f"[yellow]Race weekend still in progress[/yellow] "
            f"(sessions ingested: {', '.join(session_types)}); insights not ready yet."
        )


def _claim_digest(db, weekend_id: int) -> bool:
    """Atomically set `RaceWeekend.digest_sent_at` iff it is still NULL. True means this caller
    won the claim and may send. The one definition shared by poll's auto-send and the manual
    `send-digest --to-subscribers`, so neither can send a weekend the other already sent."""
    from sqlmodel import update

    from telogify.models import RaceWeekend

    claim = db.exec(
        update(RaceWeekend)
        .where(RaceWeekend.id == weekend_id, RaceWeekend.digest_sent_at.is_(None))
        .values(digest_sent_at=datetime.utcnow())
    )
    db.commit()
    return claim.rowcount == 1


def _maybe_send_digest(year: int, round: int, state: dict) -> None:
    """Auto-send the real digest to every confirmed subscriber the first time this weekend's
    race is ingested and its insights are persisted. Fires from `poll` only -- never from the
    manual `run-weekend` command a human runs directly -- so the one unattended, no-review send
    path is exactly the recurring cron, not every local invocation.

    `RaceWeekend.digest_sent_at` is claimed ATOMICALLY (one UPDATE ... WHERE digest_sent_at IS
    NULL) BEFORE the send is attempted, not after it succeeds. Claiming first, rather than
    marking sent after, guards against two failure modes a claim-after-send ordering can't:
    two `poll` invocations overlapping (`_POLL_TIMEOUT_S` is 90 minutes precisely because a
    cold-cache run can legitimately take that long, against a 20-30 minute cron cadence -- a
    real, not theoretical, overlap) both racing to send the same weekend, where only one UPDATE
    can win the WHERE clause; and a crash between a successful send and a later commit
    (including `_PollTimeout` itself, which can fire at any instant) leaving the guard unset and
    the next tick re-sending to every subscriber.

    The trade-off: once claimed, a failed or partial send is never auto-retried by `poll` --
    there is no way to know from here whether zero, some, or all recipients actually got the
    email, and silently re-sending to an unknown subset is worse than requiring a human to
    notice the logged failure and run `send-digest --to-subscribers` (which claims the same
    marker on success, so it and `poll` never race each other for the same weekend either)."""
    if "R" not in state.get("session_types", ()):
        return
    from sqlmodel import Session

    from telogify.config import require_production_send_urls
    from telogify.db import engine
    from telogify.email import send_digest as run_send_digest
    from telogify.models import Insight, RaceWeekend
    from telogify.pipeline import _has_existing

    try:
        # Checked BEFORE the claim below, not just inside send_digest() itself: this is the one
        # failure mode we can know for certain sent nothing at all (it never reaches Resend), so
        # unlike a real send attempt, it's safe to leave digest_sent_at unset and let the next
        # poll tick retry once the misconfiguration is fixed. send_digest() still re-checks this
        # itself as the single choke point every real send flows through -- this is belt and
        # braces for the auto-send path specifically, whose claim-then-send ordering would
        # otherwise permanently mark a weekend "sent" the moment this raises after the claim.
        require_production_send_urls()
    except Exception as exc:
        console.print(f"  [red]✗[/red] digest send blocked: {escape(str(exc))}")
        return

    with Session(engine) as db:
        weekend = db.get(RaceWeekend, state["weekend_id"])
        if weekend is None or weekend.digest_sent_at is not None:
            return
        if not _has_existing(db, weekend.id, Insight):
            return
        if not _claim_digest(db, weekend.id):
            return  # another poll invocation, or a manual send-digest, claimed it first

        try:
            sent = run_send_digest(year, round, db)
        except Exception as exc:
            console.print(f"  [red]✗[/red] digest send failed: {escape(str(exc))}")
            return
    console.print(f"  [green]✓[/green] digest auto-sent to {sent} subscriber(s)")


def _run_insights_one(year: int, round: int, force: bool = False, only: str | None = None) -> None:
    from telogify.pipeline import regen_insights

    _echo_llm_model()
    started = time.monotonic()
    with console.status(f"[bold cyan]Regenerating insights for {year} round {round}...[/bold cyan]"):
        state = regen_insights(year, round, force=force, only=only)
    elapsed = _format_elapsed(time.monotonic() - started)
    _report_insights_done(state, elapsed)


@app.command("run-weekend")
def run_weekend_cmd(
    year: int,
    round: int | None = typer.Argument(
        None, help="Round number; omit to run all completed rounds for the year."
    ),
    dry_run: bool = typer.Option(
        False, "--dry-run", help="List completed rounds only; do not run the pipeline."
    ),
    force: bool = typer.Option(
        False,
        "--force",
        help="Re-ingest already-ingested sessions and regenerate already-persisted insights. "
        "Without this, a session/insight batch that's already there is left untouched -- safe "
        "to call repeatedly (e.g. from a cron) without redoing work or re-spending LLM credits.",
    ),
) -> None:
    """Ingest a weekend (or full season), compute substrate, generate and persist 3 insights.

    Omitting ROUND runs every completed round on the FastF1 schedule (one agent call per
    weekend). Use --dry-run to preview which rounds would run without spending API credits.
    """
    if round is not None:
        from telogify.pipeline import run_weekend as run

        started = time.monotonic()
        with console.status(f"[bold cyan]Running weekend {year} round {round}...[/bold cyan]"):
            state = run(year, round, force=force)
        elapsed = _format_elapsed(time.monotonic() - started)
        _report_insights_done(state, elapsed)
        return

    from telogify.pipeline import run_season, season_rounds

    rounds = season_rounds(year)
    if not rounds:
        _echo_no_completed_rounds(year)
        return

    if dry_run:
        _echo_dry_run_rounds(year, rounds)
        return

    console.print(f"[bold]Running season {year}[/bold]: {len(rounds)} completed round(s)...")
    summary = run_season(
        year,
        force=force,
        on_round_start=_on_round_start,
        on_round_complete=_on_round_complete,
    )
    _echo_season_final_summary(summary)


def _resolve_poll_year(year: int | None, now: datetime) -> int:
    """The season year to poll: the given year, or `now`'s UTC year if omitted. Pure so the
    default-year behavior is testable without depending on the real clock."""
    return year if year is not None else now.year


def _poll_round_window(events, now: datetime) -> list[int]:
    """Round numbers whose race date falls within [`now` - _POLL_LOOKBACK, `now` + 3 days] --
    normally one round, occasionally two near back-to-backs. Mirrors
    analysis.schedule.completed_rounds's shape (pure, datetime-only) so it's testable offline
    against a stubbed schedule, no network. This is the OUTER window, wide enough for a race held
    back by incomplete results (see loader._results_ready) to keep being retried for many ticks;
    `_poll_rounds` is what `poll` actually uses and narrows it for already-ingested rounds."""
    from telogify.ingest.loader import _POLL_LOOKBACK

    window_start = now - _POLL_LOOKBACK
    window_end = now + timedelta(days=3)
    return sorted(e.round for e in events if e.round > 0 and window_start <= e.date <= window_end)


def _settled_rounds(year: int) -> frozenset[int]:
    """Rounds with nothing left for the poll to retry: the race is ingested and, on a sprint
    weekend (identified by Sprint Qualifying, which is never held back), so is the Sprint. A
    Sprint held back for incomplete results must keep its round in the poll window even after
    the Sunday race has ingested."""
    from collections import defaultdict

    from sqlmodel import Session, select

    from telogify.db import engine
    from telogify.models import RaceWeekend
    from telogify.models import Session as SessionRow

    with Session(engine) as db:
        rows = db.exec(
            select(RaceWeekend.round, SessionRow.session_type)
            .join(SessionRow, SessionRow.weekend_id == RaceWeekend.id)
            .where(RaceWeekend.year == year)
        ).all()
    types: dict[int, set[str]] = defaultdict(set)
    for rnd, session_type in rows:
        types[rnd].add(session_type)
    return frozenset(
        rnd for rnd, t in types.items() if "R" in t and ("SQ" not in t or "SPRINT" in t)
    )


def _poll_rounds(events, now: datetime, year: int) -> list[int]:
    """`_poll_round_window`, narrowed: a round whose race started more than `_STALE_AFTER` ago
    stays in only while something is still un-ingested (a race or sprint held back for
    incomplete results, see loader._results_ready). Once settled it drops out as before, so a
    finished round isn't re-analysed and re-mined on every tick for a full day. The DB is only
    consulted when some round in the window is that old."""
    from telogify.ingest.loader import _STALE_AFTER

    window = _poll_round_window(events, now)
    cutoff = now - _STALE_AFTER
    old = {e.round for e in events if e.round in window and e.date < cutoff}
    if not old:
        return window
    settled = _settled_rounds(year)
    return [r for r in window if r not in old or r not in settled]


@app.command("poll")
def poll_cmd(
    year: int | None = typer.Argument(
        None,
        help="Season year; omit to use the current UTC year. A hardcoded year would go stale "
        "at the season boundary, so the Railway cron start command should always omit this.",
    ),
) -> None:
    """Cron-safe recurring trigger: ingest whatever's newly ready in the current round window,
    and auto-send the real digest the moment a round's race is ingested and its insights are
    persisted -- unattended, no human review, per an explicit product decision (see
    `_maybe_send_digest`). This is the only path that sends a digest with no confirmation step;
    the manual `run-weekend`/`send-digest` commands are untouched.

    Intended for a fixed schedule (e.g. Railway cron every 20-30 min). Never passes --force --
    an already-ingested session or already-persisted insight batch is left untouched, so a
    repeat call within the same window is cheap and never re-spends LLM credits. Round
    selection is windowed around `now` (not "all completed rounds") so a no-op tick doesn't
    redo the analysis/candidate-mining step for every past round on every call. Wrapped in a
    hard wall-clock cap (`_PollTimeout`) so one hung FastF1 call can't silently block every
    future scheduled run -- see `_PollTimeout`'s docstring for why that cap must be a
    `BaseException` subclass."""
    from telogify.analysis.schedule import fetch_season_schedule
    from telogify.pipeline import run_weekend

    now = datetime.utcnow()
    resolved_year = _resolve_poll_year(year, now)

    events = fetch_season_schedule(resolved_year)
    if not events:
        # fetch_season_schedule swallows every failure into (), so an off-season year and a
        # persistent FastF1 outage look identical from here -- flag that explicitly rather
        # than silently reporting a healthy no-op either way.
        console.print(
            f"[yellow]Schedule fetch returned nothing for {resolved_year} "
            "(off-season, or FastF1 is unreachable -- indistinguishable from here).[/yellow]"
        )
        return

    rounds = _poll_rounds(events, now, resolved_year)
    if not rounds:
        console.print(
            f"[yellow]Schedule fetched for {resolved_year}; no rounds in the current window.[/yellow]"
        )
        return

    signal.signal(signal.SIGALRM, _raise_poll_timeout)
    signal.alarm(_POLL_TIMEOUT_S)
    try:
        for rnd in rounds:
            started = time.monotonic()
            console.print(f"  [cyan]→[/cyan] round [bold]{rnd}[/bold] polling...")
            state = run_weekend(resolved_year, rnd)
            elapsed = _format_elapsed(time.monotonic() - started)
            _report_insights_done(state, elapsed)
            _maybe_send_digest(resolved_year, rnd, state)
    finally:
        signal.alarm(0)


@app.command("run-insights")
def run_insights_cmd(
    year: int,
    round: int | None = typer.Argument(
        None, help="Round number; omit to regenerate insights for all completed rounds."
    ),
    dry_run: bool = typer.Option(
        False, "--dry-run", help="List completed rounds only; do not call the agent."
    ),
    workers: int = typer.Option(
        4, "--workers", help="Rounds to regenerate in parallel. Lower if you hit LLM rate limits."
    ),
    force: bool = typer.Option(
        False,
        "--force",
        help="Regenerate an insight batch even if it's already persisted. Without this, a round "
        "whose insights are already generated is left untouched -- safe to call repeatedly "
        "without re-spending LLM credits.",
    ),
    only: str | None = typer.Option(
        None,
        "--only",
        help="Regenerate just one batch: race, quali or sprint-quali (needs ROUND). With --force "
        "this redoes e.g. only the race insights, leaving the qualifying batches untouched.",
    ),
) -> None:
    """Regenerate only the 3 insights from already-ingested data (LLM only, no FastF1 ingest).

    Recomputes candidates and re-runs the agent. Omitting ROUND runs every completed round on
    the schedule (rounds run in parallel across --workers threads). Use --dry-run to preview
    without API spend. Requires prior ingest via run-weekend."""
    from telogify.pipeline import REGEN_BATCHES

    if only is not None:
        if only not in REGEN_BATCHES:
            raise typer.BadParameter(f"must be one of: {', '.join(REGEN_BATCHES)}", param_hint="--only")
        if round is None:
            raise typer.BadParameter("requires a ROUND", param_hint="--only")
    if round is not None:
        _run_insights_one(year, round, force=force, only=only)
        return

    from telogify.pipeline import run_insights_season, season_rounds

    rounds = season_rounds(year)
    if not rounds:
        _echo_no_completed_rounds(year)
        return

    if dry_run:
        _echo_llm_model()
        _echo_dry_run_rounds(year, rounds)
        return

    _echo_llm_model()
    console.print(
        f"[bold]Regenerating insights for season {year}[/bold]: {len(rounds)} completed round(s), "
        f"{min(workers, len(rounds))} in parallel..."
    )
    summary = run_insights_season(
        year,
        max_workers=workers,
        force=force,
        on_round_start=_on_round_start_line,
        on_round_complete=_on_round_complete,
    )
    _echo_season_final_summary(summary)


@app.command("run-season-deployment")
def run_season_deployment_cmd(year: int) -> None:
    """Regenerate the season deployment section's LLM verdicts (one per power-unit
    manufacturer, ranked best to worst) from already-ingested accel samples. LLM only, no
    FastF1 ingest; needs at least 3 power-unit manufacturers with race data this year."""
    from sqlmodel import Session

    from telogify.agent.season_deployment import (
        generate_season_deployment_verdicts,
        persist_season_deployment,
    )
    from telogify.analysis.season import build_season_accel_scatter
    from telogify.db import engine

    _echo_llm_model()
    started = time.monotonic()
    with Session(engine) as db:
        scatter = build_season_accel_scatter(year, db)
        with console.status(f"[bold cyan]Writing season {year} deployment verdicts...[/bold cyan]"):
            verdicts, metrics = generate_season_deployment_verdicts(scatter)
        if not verdicts:
            console.print(f"[yellow]Not enough power-unit data for {year} yet; nothing persisted.[/yellow]")
            return
        persist_season_deployment(year, verdicts, metrics, db)
    elapsed = _format_elapsed(time.monotonic() - started)
    console.print(f"[green]Done:[/green] persisted [bold]{len(verdicts)}[/bold] verdict(s) [dim]({elapsed})[/dim].")


@app.command("refresh-race-start")
def refresh_race_start_cmd(
    year: int,
    round: int,
    dry_run: bool = typer.Option(False, "--dry-run", help="Print the times that would be written; write nothing."),
) -> None:
    """Backfill a round's race-start (0-100 / 0-200 km/h) numbers from lap-1 telemetry.

    For a race ingested before race starts were extracted. Re-fetches only that race's telemetry
    and rewrites only its RaceStart rows, plus any red-flag restarts (season ranking only; no LLM, no
    other tables)."""
    from telogify.pipeline import run_refresh_race_start

    from telogify.analysis.race_start import SKIP_LABEL

    result = run_refresh_race_start(year, round, dry_run=dry_run)
    if result is None:
        console.print(f"[yellow]No usable race-start data for {year} round {round} (no telemetry, or a failed read); nothing written.[/yellow]")
        return
    found, skipped, restarts = result

    def fmt(v: float | None, spec: str) -> str:
        return "   -  " if v is None else format(v, spec)

    for driver, d in sorted(found.items(), key=lambda kv: kv[1]["t_0_200_s"] or kv[1]["t_0_100_s"]):
        console.print(
            f"{driver:>4}  0-100 {d['t_0_100_s']:.2f}s   0-200 {fmt(d['t_0_200_s'], '.2f')}s   "
            f"{fmt(d['v_75m_kmh'], '.0f')} km/h @ 75 m"
        )
    by_reason: dict[str, list[str]] = {}
    for driver, (_, why) in sorted(skipped.items()):
        by_reason.setdefault(SKIP_LABEL[why], []).append(driver)
    for label, drivers in by_reason.items():
        console.print(f"  not listed, {label}: {', '.join(drivers)}")
    verb = "would be written" if dry_run else "written"
    console.print(f"[green]{len(found)} drivers {verb}, {len(skipped)} not listed.[/green]")
    for i, rows in enumerate(restarts, start=1):
        med = statistics.median(r["t_0_100_s"] for r in rows.values())
        console.print(f"  restart {i} (season ranking only): {len(rows)} drivers, median 0-100 {med:.2f}s, {verb}.")


@app.command("refresh-top-speeds")
def refresh_top_speeds_cmd(
    year: int,
    round: int,
    dry_run: bool = typer.Option(False, "--dry-run", help="Print each driver's median/max; write nothing."),
) -> None:
    """Backfill a round's per-lap race top speeds (the weekend page's Top speeds card).

    For a race ingested before top speeds were extracted. Re-fetches only that race's car data and
    rewrites only its LapTopSpeed rows (no LLM, no other tables)."""
    from telogify.analysis.top_speeds import summarize
    from telogify.pipeline import run_refresh_top_speeds

    rows = run_refresh_top_speeds(year, round, dry_run=dry_run)
    if rows is None:
        console.print(f"[yellow]No usable top-speed data for {year} round {round}; nothing written.[/yellow]")
        return
    for d in summarize(rows)["drivers"]:
        console.print(
            f"{d['driver']:>4}  median {d['median_kmh']:.0f}  max {d['max_kmh']:.0f} km/h  "
            f"({d['n_near']}/{d['n_laps']} laps near the car ahead)"
        )
    verb = "would be written" if dry_run else "written"
    console.print(f"[green]{len(rows)} laps {verb}.[/green]")


@app.command("refresh-quali-traces")
def refresh_quali_traces_cmd(
    year: int,
    round: int,
    dry_run: bool = typer.Option(False, "--dry-run", help="Print each session's top laps; write nothing."),
) -> None:
    """Rebuild a round's "fight to pole" traces from each driver's final-segment lap (no LLM, no other tables).

    For a round ingested before traces used the final segment (2026 R20 Sao Paulo showed Q2 laps against
    a wet Q3 pole)."""
    from telogify.pipeline import run_refresh_quali_traces

    out = run_refresh_quali_traces(year, round, dry_run=dry_run)
    if not out:
        console.print(f"[yellow]No usable qualifying traces for {year} round {round} (empty read, or no segment split); nothing written.[/yellow]")
        return
    for code, traces in out.items():
        top = sorted(traces.items(), key=lambda kv: kv[1]["lap_time_s"])[:3]
        laps = ", ".join(f"{d} {v['lap_time_s']:.3f}{' (pole)' if v['is_pole'] else ''}" for d, v in top)
        verb = "would be written" if dry_run else "written"
        console.print(f"[green]{code}: {len(traces)} drivers {verb}.[/green] Quickest: {laps}")


@app.command("refresh-results")
def refresh_results_cmd(
    year: int,
    round: int,
    dry_run: bool = typer.Option(
        False, "--dry-run", help="Report what would change (stored vs official positions); write nothing."
    ),
) -> None:
    """Repair a round's finishing order from FastF1's now-complete results (no LLM, no other tables).

    For a race ingested while FastF1's results were degraded (no times/laps/status, and positions
    that ignore the official classification). Rewrites only that race's SessionResult rows, and
    only from a complete upstream table; use --dry-run first."""
    from telogify.pipeline import run_refresh_results

    outcomes = run_refresh_results(year, round, dry_run=dry_run)
    if not outcomes:
        console.print(f"[yellow]No ingested race-like session to refresh for {year} round {round}.[/yellow]")
        return
    for o in outcomes:
        colour = "green" if o.refreshed else "yellow"
        console.print(f"[{colour}]{o.code}[/{colour}]: {o.detail}")
        for change in o.changes:
            console.print(f"    {change}")
        if o.refreshed and not o.changes:
            verb = "would be" if dry_run else "were"
            console.print(f"    (no position changes; times, laps and status {verb} refreshed)")
    if not dry_run and any(o.refreshed for o in outcomes):
        console.print(
            "[dim]Only the finishing order was repaired: insights and any digest already built "
            "from the old results are unchanged. To regenerate the race insights: "
            f"telogify run-insights {year} {round} --force --only race[/dim]"
        )


@app.command("ingest")
def ingest_cmd(
    year: int,
    round: int | None = typer.Argument(
        None, help="Round number; omit to ingest all completed rounds for the year."
    ),
    dry_run: bool = typer.Option(
        False, "--dry-run", help="List completed rounds only; do not ingest."
    ),
) -> None:
    """Re-run FastF1 ingest only: no analysis, no candidates, no LLM spend.

    Rewrites every ingest extractor's tables idempotently from the FastF1 cache; use after an
    ingest extractor changes. Omitting ROUND ingests every completed round on the schedule."""
    from telogify.pipeline import run_ingest, season_rounds

    if round is not None:
        with console.status(f"[bold cyan]Ingesting {year} round {round}...[/bold cyan]"):
            run_ingest(year, round)
        console.print("[green]Done.[/green]")
        return

    rounds = season_rounds(year)
    if not rounds:
        _echo_no_completed_rounds(year)
        return

    if dry_run:
        _echo_dry_run_rounds(year, rounds)
        return

    console.print(f"[bold]Ingesting season {year}[/bold]: {len(rounds)} completed round(s)...")
    table = Table(title="Summary")
    table.add_column("Round", justify="right")
    table.add_column("Status")
    table.add_column("Time", justify="right")
    failed: list[tuple[int, str]] = []
    for i, rnd in enumerate(rounds, start=1):
        started = time.monotonic()
        status = console.status(f"[bold cyan]round {rnd} ({i}/{len(rounds)}): ingesting...[/bold cyan]")
        status.start()
        try:
            run_ingest(year, rnd)
            status.stop()
            elapsed = _format_elapsed(time.monotonic() - started)
            console.print(f"  [green]✓[/green] round [bold]{rnd}[/bold] ({i}/{len(rounds)}): ok [dim]({elapsed})[/dim]")
            table.add_row(str(rnd), "[green]OK[/green]", elapsed)
        except Exception as exc:
            status.stop()
            elapsed = _format_elapsed(time.monotonic() - started)
            console.print(
                f"  [red]✗[/red] round [bold]{rnd}[/bold] ({i}/{len(rounds)}): "
                f"[red]failed[/red] [dim]({elapsed})[/dim] - {escape(str(exc))}"
            )
            table.add_row(str(rnd), "[red]FAILED[/red]", elapsed)
            failed.append((rnd, str(exc)))

    console.print()
    console.print(table)
    if failed:
        _print_failures(failed)
        raise typer.Exit(code=1)
    console.print(f"\n[green]Done:[/green] {len(rounds)} round(s) ingested.")


@app.command("diagnose")
def diagnose(year: int, round: int) -> None:
    """Print per-constructor clean-lap counts and mean attribution confidence."""
    from sqlmodel import Session

    from telogify.analysis.diagnose import diagnose as run_diagnose
    from telogify.db import engine

    with Session(engine) as db:
        console.print(escape(run_diagnose(year, round, db)))


def _render_insight_block(
    slot: int,
    header: str,
    body: str,
    *,
    team: str | None = None,
    model_used: str | None = None,
    prompt_version: str | None = None,
) -> str:
    label = f"[bold]{escape(team)}[/bold]: " if team else ""
    provenance = (
        f"\n[dim italic]{escape(model_used or '?')} · prompt v{escape(prompt_version or '?')}[/dim italic]"
        if model_used or prompt_version
        else ""
    )
    return (
        f"[cyan]({slot})[/cyan] {label}[bold]{escape(header)}[/bold]\n"
        f"[dim]{escape(body)}[/dim]{provenance}"
    )


@app.command("list-insights")
def list_insights(
    year: int | None = typer.Argument(None, help="Omit for every weekend."),
    round: int | None = typer.Argument(None, help="Requires YEAR; omit for the whole season."),
) -> None:
    """Print all persisted insights, grouped by race weekend."""
    from sqlmodel import Session, select

    from telogify.db import engine
    from telogify.models import Insight, QualiInsight, RaceWeekend

    with Session(engine) as db:
        query = select(RaceWeekend).order_by(RaceWeekend.year, RaceWeekend.round)
        if year is not None:
            query = query.where(RaceWeekend.year == year)
        if round is not None:
            query = query.where(RaceWeekend.round == round)
        weekends = db.exec(query).all()

        if not weekends:
            console.print("[yellow]No race weekends found.[/yellow]")
            return

        for weekend in weekends:
            insights = db.exec(
                select(Insight)
                .where(Insight.weekend_id == weekend.id)
                .order_by(Insight.slot)
            ).all()
            quali_insights = db.exec(
                select(QualiInsight)
                .where(QualiInsight.weekend_id == weekend.id, QualiInsight.session_type == "Q")
                .order_by(QualiInsight.slot)
            ).all()
            sprint_quali_insights = db.exec(
                select(QualiInsight)
                .where(QualiInsight.weekend_id == weekend.id, QualiInsight.session_type == "SQ")
                .order_by(QualiInsight.slot)
            ).all()

            blocks: list[str] = []
            if not insights:
                blocks.append("[dim](no insights persisted)[/dim]")
            else:
                blocks.extend(
                    _render_insight_block(
                        i.slot, i.header, i.explanation_web,
                        model_used=i.model_used, prompt_version=i.prompt_version,
                    )
                    for i in insights
                )

            if quali_insights:
                blocks.append("[bold]Qualifying:[/bold]")
                blocks.extend(
                    _render_insight_block(
                        i.slot, i.header, i.explanation_web, team=i.team,
                        model_used=i.model_used, prompt_version=i.prompt_version,
                    )
                    for i in quali_insights
                )
            else:
                blocks.append("[bold]Qualifying:[/bold] [dim](none persisted)[/dim]")

            if sprint_quali_insights:
                blocks.append("[bold]Sprint Qualifying:[/bold]")
                blocks.extend(
                    _render_insight_block(
                        i.slot, i.header, i.explanation_web, team=i.team,
                        model_used=i.model_used, prompt_version=i.prompt_version,
                    )
                    for i in sprint_quali_insights
                )

            title = (
                f"{weekend.year} Round {weekend.round}: {escape(weekend.event_name)} "
                f"({escape(weekend.circuit_name)}, {escape(weekend.country)})"
            )
            console.print(Panel("\n\n".join(blocks), title=title, title_align="left", border_style="cyan"))


@app.command("send-digest")
def send_digest(
    year: int,
    round: int,
    to_subscribers: bool = typer.Option(
        False, "--to-subscribers", help="Send to every confirmed subscriber."
    ),
    dry_run: bool = typer.Option(
        False, "--dry-run", help="List who would receive it, send nothing."
    ),
) -> None:
    """Email the 3 insights for a weekend via Resend.

    Default behaviour is unchanged. --to-subscribers is opt-in and asks for confirmation before
    a real mass send, because the subscriber list is new and a mistaken blast cannot be undone.
    """
    from sqlmodel import Session
    from sqlmodel import select

    from telogify.db import engine, set_service_scope
    from telogify.email import send_digest as run_send
    from telogify.models import Subscriber

    with Session(engine) as db:
        if to_subscribers or dry_run:
            set_service_scope(db)
            recipients = [
                s.email
                for s in db.exec(
                    select(Subscriber).where(Subscriber.status == "confirmed")
                ).all()
            ]
            if not recipients:
                console.print("[yellow]No confirmed subscribers.[/yellow]")
                return
            console.print(f"{len(recipients)} confirmed subscriber(s):")
            for email in recipients:
                console.print(f"  {email}")
            if dry_run:
                console.print("[yellow]Dry run: nothing sent.[/yellow]")
                return
            if not typer.confirm(f"Send the {year} round {round} digest to all {len(recipients)}?"):
                console.print("[yellow]Aborted.[/yellow]")
                return

        if to_subscribers:
            # Claims the same guard poll's auto-send uses, BEFORE sending, so a manual blast
            # and an unattended poll tick can never both send the same weekend. If poll (or an
            # earlier manual send) already claimed it, sending again needs a second yes.
            from telogify.config import require_production_send_urls, settings
            from telogify.models import RaceWeekend

            # Checked BEFORE the claim, as in _maybe_send_digest: a send that is certain to
            # fail must not leave the weekend marked sent.
            if not settings.resend_api_key:
                raise RuntimeError("RESEND_API_KEY is not set; cannot send the digest.")
            require_production_send_urls()

            weekend = db.exec(
                select(RaceWeekend).where(RaceWeekend.year == year, RaceWeekend.round == round)
            ).first()
            if weekend is not None and not _claim_digest(db, weekend.id):
                console.print(
                    f"[yellow]This digest was already sent ({weekend.digest_sent_at}).[/yellow]"
                )
                if not typer.confirm("Send it to every subscriber AGAIN?"):
                    console.print("[yellow]Aborted.[/yellow]")
                    return
        sent = run_send(year, round, db)
    console.print(f"[green]Sent digest to {sent} recipient(s).[/green]")


@app.command("preview-optin-email")
def preview_optin_email(
    kind: str = typer.Argument(..., help="verify | welcome"),
    out: str = typer.Option("", "--out", help="Path to write. Defaults to optin-<kind>.html."),
) -> None:
    """Render a verification or welcome email to a local HTML file. No send, no API key.

    Same role as preview-digest: these have to be checked against a real Gmail screenshot at
    the calibrated 514px viewport, never trusted from how Chromium renders them.
    """
    from pathlib import Path

    from telogify.email import render_verification_email, render_welcome_email

    renderers = {
        "verify": lambda: render_verification_email("PREVIEW_TOKEN"),
        "welcome": lambda: render_welcome_email("1.previewsignature"),
    }
    if kind not in renderers:
        console.print(f"[red]kind must be one of: {', '.join(renderers)}[/red]")
        raise typer.Exit(1)

    path = Path(out or f"optin-{kind}.html")
    path.write_text(renderers[kind]())
    console.print(f"[green]Wrote {path}[/green]")


@app.command("preview-digest")
def preview_digest(
    year: int,
    round: int,
    out: str = typer.Option("digest-preview.html", "--out", help="Path to write the rendered HTML."),
) -> None:
    """Render the email digest to a local HTML file for browser preview. No send, no API key."""
    from pathlib import Path

    from sqlmodel import Session

    from telogify.db import engine
    from telogify.email import render_digest_preview

    with Session(engine) as db:
        html_body = render_digest_preview(year, round, db)
    # Already a full standalone document (real Google Fonts need a <head>).
    Path(out).write_text(html_body)
    console.print(f"[green]Wrote preview to[/green] [cyan]{escape(out)}[/cyan]")


@app.command("emailsim-probe")
def emailsim_probe(
    kind: str = typer.Option("color", "--kind", help="Which probe to render: color | css | image."),
    out: str = typer.Option("probe.html", "--out", help="Path to write the rendered HTML."),
) -> None:
    """Render an emailsim probe email to a local HTML file. No send, no API key."""
    from pathlib import Path

    from telogify.config import settings
    from telogify.emailsim.probe import render_probe_a, render_probe_b, render_probe_e

    if kind == "color":
        html_body = render_probe_a()
    elif kind == "css":
        html_body = render_probe_b()
    elif kind == "image":
        html_body = render_probe_e(settings.web_base_url)
    else:
        raise typer.BadParameter(f"unknown probe kind {kind!r} (expected: color | css | image)")
    Path(out).write_text(html_body)
    console.print(f"[green]Wrote probe to[/green] [cyan]{escape(out)}[/cyan]")


@app.command("emailsim-extract")
def emailsim_extract(
    shot: str = typer.Argument(..., help="Path to a screenshot PNG."),
    kind: str = typer.Option("color", "--kind", help="Which probe this screenshot is of: color | css | image."),
    out: str = typer.Option("extract.json", "--out", help="Path to write the measured results as JSON."),
    debug_overlay: str = typer.Option(
        None, "--debug-overlay", help="Optional path to write an annotated overlay PNG."
    ),
    tol: int = typer.Option(40, "--tol", help="Color-distance tolerance for locating the magenta frame."),
) -> None:
    """Extract measured results from a probe screenshot. Always prints a summary so a bad
    extraction is visible immediately rather than silently trusted."""
    import json
    from pathlib import Path

    from telogify.emailsim.extract import (
        draw_debug_overlay,
        load_image,
        locate_and_classify,
        locate_and_extract,
        locate_frames,
    )
    from telogify.emailsim.probe import probe_a_grids, probe_b_grids, probe_e_grids

    image = load_image(shot)

    if kind in ("color", "image"):
        grids = probe_a_grids() if kind == "color" else probe_e_grids()
        results = locate_and_extract(image, grids, tol=tol)
        payload = {
            grid_name: [
                {"row": m.row, "col": m.col, "expected_hex": m.expected_hex, "measured_hex": m.measured_hex, "delta": m.delta}
                for m in measurements
            ]
            for grid_name, measurements in results.items()
        }
        total = sum(len(v) for v in results.values())
        max_delta = max((m.delta for measurements in results.values() for m in measurements), default=0.0)
        if kind == "image":
            for grid_name, measurements in results.items():
                m = measurements[0]
                console.print(f"  [cyan]{grid_name:<28}[/cyan] sent {m.expected_hex} -> measured {m.measured_hex} (delta {m.delta:.1f})")
        console.print(
            f"[green]Extracted {total} swatches[/green] across {len(results)} grid(s). "
            f"Max delta from sent color: {max_delta:.1f}"
        )
    elif kind == "css":
        grids = probe_b_grids()
        results = locate_and_classify(image, grids, tol=tol)
        payload = {
            grid_name: [
                {"id": v.id, "label": v.label, "verdict": v.verdict, "measured_rgb": v.measured_rgb}
                for v in verdicts
            ]
            for grid_name, verdicts in results.items()
        }
        for verdicts in results.values():
            for v in verdicts:
                console.print(f"  [cyan]{v.id:<28}[/cyan] {v.verdict}")
        total = sum(len(v) for v in results.values())
        console.print(f"[green]Classified {total} CSS test(s).[/green]")
    else:
        raise typer.BadParameter(f"unknown probe kind {kind!r} (expected: color | css | image)")

    if debug_overlay:
        boxes = locate_frames(image, tol=tol)
        overlay = draw_debug_overlay(image, grids, boxes)
        overlay.save(debug_overlay)
        console.print(f"[green]Wrote debug overlay to[/green] [cyan]{escape(debug_overlay)}[/cyan]")

    Path(out).write_text(json.dumps(payload, indent=2))
    console.print(f"[green]Wrote results to[/green] [cyan]{escape(out)}[/cyan]")


@app.command("emailsim-send")
def emailsim_send(
    to: str = typer.Option(..., "--to", help="Recipient email address."),
    kind: str = typer.Option("color", "--kind", help="Which probe to send: color | css | image."),
) -> None:
    """Send an emailsim probe via Resend. Real send, real API key required."""
    from telogify.config import settings
    from telogify.emailsim.probe import render_probe_a, render_probe_b, render_probe_e

    if kind == "color":
        html_body, subject = render_probe_a(), "emailsim Probe A -- color calibration"
    elif kind == "css":
        html_body, subject = render_probe_b(), "emailsim Probe B -- CSS support matrix"
    elif kind == "image":
        html_body, subject = render_probe_e(settings.web_base_url), "emailsim Probe E -- image color survival"
    else:
        raise typer.BadParameter(f"unknown probe kind {kind!r} (expected: color | css | image)")

    if not settings.resend_api_key:
        raise RuntimeError("RESEND_API_KEY is not set; cannot send the probe.")

    import resend

    resend.api_key = settings.resend_api_key
    resend.Emails.send({"from": settings.resend_from, "to": [to], "subject": subject, "html": html_body})
    console.print(f"[green]Sent {kind} probe to[/green] [cyan]{escape(to)}[/cyan]")


@app.command("emailsim-render")
def emailsim_render(
    year: int,
    round: int,
    client: str = typer.Option("gmail-ios", "--client", help="Client profile family: gmail-ios."),
    theme: str = typer.Option("light", "--theme", help="light | dark."),
    out: str = typer.Option("digest-simulated.html", "--out", help="Path to write the simulated HTML."),
) -> None:
    """Render the real digest through a measured emailsim profile (color transform + CSS
    support stripping), for comparison against the current naive/emulated render. No send."""
    from pathlib import Path

    from sqlmodel import Session

    from telogify.db import engine
    from telogify.email import render_digest_preview
    from telogify.emailsim.profiles import get_profile
    from telogify.emailsim.simulate import apply

    profile = get_profile(f"{client}-{theme}")
    with Session(engine) as db:
        html_body = render_digest_preview(year, round, db)
    simulated = apply(html_body, profile)
    Path(out).write_text(simulated)
    console.print(f"[green]Wrote simulated ({profile.name}) digest to[/green] [cyan]{escape(out)}[/cyan]")
    if profile.viewport_width:
        console.print(
            f"[yellow]Screenshot at {profile.viewport_width}px width[/yellow] to match this "
            "profile's measured viewport, not an arbitrary mobile width."
        )


if __name__ == "__main__":
    app()
