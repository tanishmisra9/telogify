"""Season Snapshot: cross-round rollup of already-computed per-weekend team metrics.

Nothing here is a new class of number. Each weekend's per-constructor figures (race-pace
gap, qualifying gap, top-speed deficit, sector dominance, tyre degradation) come from the
SAME analysis functions the weekend endpoints use, then get averaged across the season per
team. Aggregation, not new analysis. The two metrics that drive the overall ranking (race
pace, qualifying gap) use a recency-weighted average (see RECENCY_HALF_LIFE_ROUNDS); every
other metric stays a flat mean.

The pure functions (aggregate / _normalize / overall_ranking / confidence) are unit-tested
offline; build_season_snapshot is the thin DB orchestrator, mirroring constructor_index.py.
"""

from collections import defaultdict
from statistics import mean, median, pstdev

from sqlmodel import Session as DBSession
from sqlmodel import select

from telogify.analysis.attribution import _driver_constructor_map
from telogify.analysis.sessions import pick_session
from telogify.analysis.degradation import fit_all_groups
from telogify.analysis.quali_character import fastest_qualifier_per_constructor
from telogify.analysis.race_pace import constructor_median_gaps
from telogify.analysis.sectors import sector_dominance
from telogify.models import AccelSample, QualiCharacter, RaceWeekend, SectorBest, Session, Stint

# Weighting locked with the user: race pace 60%, qualifying 40%.
RACE_WEIGHT = 0.6
QUALI_WEIGHT = 0.4
_KMH_TO_MPH = 0.621371

# Recency: a round's influence on the season mean halves every this many rounds back from the
# season's current round. Gentle by design -- rewards sustained recent form, not one fluke race.
RECENCY_HALF_LIFE_ROUNDS = 6.0


# --- pure aggregation ------------------------------------------------------


def aggregate(values: list[float | None]) -> dict:
    """{mean, spread, n} over a metric's per-round values; spread = population stdev
    (0.0 for a single round, so a consistent team reads differently from a swingy one).
    No values -> all None."""
    vals = [v for v in values if v is not None]
    if not vals:
        return {"mean": None, "spread": None, "n": 0}
    return {"mean": mean(vals), "spread": pstdev(vals) if len(vals) > 1 else 0.0, "n": len(vals)}


def _recency_weight(round_: int, current_round: int) -> float:
    """Exponential decay: 1.0 at the current round, halving every RECENCY_HALF_LIFE_ROUNDS
    rounds back. Keyed on round number, not a date -- no weekend/session row has a timestamp."""
    return 0.5 ** ((current_round - round_) / RECENCY_HALF_LIFE_ROUNDS)


def weighted_aggregate(values_by_round: list[tuple[int, float]], current_round: int) -> dict:
    """Same {mean, spread, n} shape as aggregate(), but mean is recency-weighted (see
    _recency_weight) so recent rounds count more without discarding older ones. spread/n stay
    unweighted population stats over the raw values -- season-long consistency is a genuinely
    different signal from the recency-weighted mean that drives ranking. No values -> all None."""
    if not values_by_round:
        return {"mean": None, "spread": None, "n": 0}
    rounds, vals = zip(*values_by_round)
    weights = [_recency_weight(r, current_round) for r in rounds]
    wmean = sum(w * v for w, v in zip(weights, vals)) / sum(weights)
    return {"mean": wmean, "spread": pstdev(vals) if len(vals) > 1 else 0.0, "n": len(vals)}


# Rank movement needs enough rounds to mean anything.
MIN_ROUNDS_FOR_FORM = 4


def form_movement(values_by_key: dict[str, list[tuple[int, float]]], current_round: int) -> dict[str, dict]:
    """Per key: the recency-weighted and the flat mean of its per-round values (lower = better),
    each one's rank across keys, and form_places = rank_flat - rank_weighted. Positive means the key
    ranks higher on recent form than over the whole season, so it is relative to the rest of the
    field (every team's gap shrinks over a season; weighted minus flat would call everyone improving).
    form_places is None below MIN_ROUNDS_FOR_FORM rounds. Keys with no values are omitted."""
    stats = {}
    for key, vals in values_by_key.items():
        if vals:
            stats[key] = {
                "weighted": weighted_aggregate(vals, current_round)["mean"],
                "flat": sum(v for _, v in vals) / len(vals),
                "n": len(vals),
            }

    def rank_by(field: str) -> dict[str, int]:
        ordered = sorted(stats, key=lambda k: stats[k][field])
        return {k: i + 1 for i, k in enumerate(ordered)}

    rw, rf = rank_by("weighted"), rank_by("flat")
    return {
        k: {
            "weighted": st["weighted"],
            "rank_weighted": rw[k],
            "rank_flat": rf[k],
            "form_places": rf[k] - rw[k] if st["n"] >= MIN_ROUNDS_FOR_FORM else None,
        }
        for k, st in stats.items()
    }


def _normalize(means: dict[str, float | None]) -> dict[str, float]:
    """Min-max each team's mean deficit onto 0..1 (0 = best/smallest, 1 = worst). Teams with
    no value are dropped; a single team maps to 0.0."""
    present = {c: m for c, m in means.items() if m is not None}
    if not present:
        return {}
    lo, hi = min(present.values()), max(present.values())
    span = hi - lo
    if span == 0:
        return {c: 0.0 for c in present}
    return {c: (m - lo) / span for c, m in present.items()}


def overall_ranking(
    pace_means: dict[str, float | None], quali_means: dict[str, float | None]
) -> dict[str, dict]:
    """Blend normalized race-pace and qualifying deficits (0.6/0.4), rank ascending
    (lower score = faster overall). Returns {constructor: {"score", "rank"}}.

    A team missing one metric is scored on the other alone rather than sunk; a team missing
    both is omitted here and ranked last by the caller.
    """
    npace = _normalize(pace_means)
    nquali = _normalize(quali_means)
    scores: dict[str, float] = {}
    for c in set(npace) | set(nquali):
        p, q = npace.get(c), nquali.get(c)
        if p is not None and q is not None:
            scores[c] = RACE_WEIGHT * p + QUALI_WEIGHT * q
        else:
            scores[c] = p if p is not None else q  # ponytail: one-metric team scored on it alone
    ordered = sorted(scores, key=lambda c: scores[c])
    return {c: {"score": scores[c], "rank": i + 1} for i, c in enumerate(ordered)}


def _blended_gap_s(pace_means: dict[str, float | None], ranking: dict[str, dict]) -> dict[str, float]:
    """Rescale each team's overall_ranking score (0.6/0.4 blend, normalized 0..1) back onto
    pace_gap's own seconds span. `score` is an affine transform of this value (same lo/span for
    every team), so sorting by it is identical to sorting by overall_rank -- the displayed gap
    and the ranking order can never disagree, unlike showing race pace alone."""
    present_pace = [v for v in pace_means.values() if v is not None]
    if not present_pace:
        return {}
    lo, span = min(present_pace), max(present_pace) - min(present_pace)
    return {c: r["score"] * span + lo for c, r in ranking.items()}


def _reference_compound(deg_vals: dict[str, list[tuple[str, float, int]]]) -> str | None:
    """The compound the field ran the most laps on across the season. Comparing every team's
    degradation on this one tyre keeps it apples-to-apples (compounds have different baselines)."""
    laps: dict[str, int] = defaultdict(int)
    for fits in deg_vals.values():
        for compound, _slope, n in fits:
            laps[compound] += n
    return max(laps, key=laps.get) if laps else None


def _tyre_deg_on_ref(fits: list[tuple[str, float, int]], ref_compound: str | None) -> float | None:
    """Median degradation slope on the reference compound; falls back to all compounds pooled
    for a team that never ran the reference tyre (so it is still ranked, just less comparably)."""
    on_ref = [s for compound, s, _n in fits if compound == ref_compound]
    vals = on_ref or [s for _c, s, _n in fits]
    return median(vals) if vals else None


def confidence(n_rounds_with_data: int, total_rounds: int) -> str:
    """Season-view thin-data flag: a team seen in few of the season's rounds reads as lower
    confidence rather than being averaged in as equal to a full-season sample."""
    if total_rounds <= 0 or n_rounds_with_data == 0:
        return "low"
    frac = n_rounds_with_data / total_rounds
    if frac >= 0.75:
        return "high"
    if frac >= 0.4:
        return "med"
    return "low"


# --- DB orchestration ------------------------------------------------------


def _weekend_metrics(db: DBSession, dc_map: dict[str, str], sessions: list[Session]) -> dict[str, dict]:
    """Per-constructor metrics for one weekend, each as {constructor: value}, reusing the
    weekend-level analysis functions over the same source tables the weekend routes read."""
    out: dict[str, dict] = {
        "pace_gap": {},
        "quali_gap_pct": {},
        "top_speed_deficit_kmh": {},
        "sector_dominance_count": {},
        "tyre_deg": {},
    }

    # Race: pace gap AND tyre degradation from one load of the race stints.
    race = pick_session(sessions, ("R", "SPRINT"))
    if race is not None:
        stints = db.exec(select(Stint).where(Stint.session_id == race.id)).all()
        stint_dicts = [
            {
                "driver": st.driver,
                "constructor": dc_map.get(st.driver),
                "compound": st.compound,
                "lap_times": st.lap_times_json or [],
                "stint_number": st.stint_number,
                "lap_start": st.lap_start,
            }
            for st in stints
            if dc_map.get(st.driver)
        ]
        out["pace_gap"] = constructor_median_gaps(stint_dicts)

        deg_points = [
            {"constructor": dc_map[st.driver], "driver": st.driver, "compound": st.compound, "tyre_age": age, "lap_time_s": t}
            for st in stints
            if dc_map.get(st.driver)
            for age, t in zip(st.tyre_ages_json or [], st.lap_times_json or [])
            if age is not None
        ]
        # Keep each per-(compound) slope WITH its compound and lap count. The season rollup
        # compares teams on a single reference compound (see build_season_snapshot): pooling
        # compounds with different baselines (HARD wears more than MEDIUM) confounds the car's
        # own tyre handling with which tyre it happened to run.
        slopes: dict[str, list[tuple[str, float, int]]] = defaultdict(list)
        for f in fit_all_groups(deg_points):
            slopes[f.constructor].append((f.compound, f.slope_s_per_lap, f.n_laps))
        out["tyre_deg"] = dict(slopes)

    # Qualifying: gap %, top-speed deficit, sector dominance count.
    quali = pick_session(sessions, ("Q", "SQ"))
    if quali is not None:
        qc = db.exec(select(QualiCharacter).where(QualiCharacter.session_id == quali.id)).all()
        rows = [
            {"constructor": r.constructor, "lap_time_s": r.lap_time_s, "top_speed_kmh": r.top_speed_kmh}
            for r in qc
            if r.constructor and r.lap_time_s is not None
        ]
        reps = fastest_qualifier_per_constructor(rows)
        if reps:
            fastest = reps[0]["lap_time_s"]
            out["quali_gap_pct"] = {
                r["constructor"]: (r["lap_time_s"] - fastest) / fastest * 100.0 for r in reps
            }

        tops: dict[str, float] = {}
        for r in qc:
            if r.constructor and r.top_speed_kmh is not None:
                tops[r.constructor] = max(tops.get(r.constructor, 0.0), r.top_speed_kmh)
        if tops:
            session_best = max(tops.values())
            out["top_speed_deficit_kmh"] = {c: session_best - v for c, v in tops.items()}

        sec_rows = [
            {"driver": r.driver, "sector": r.sector, "best_time_s": r.best_time_s, "constructor": dc_map.get(r.driver)}
            for r in db.exec(select(SectorBest).where(SectorBest.session_id == quali.id)).all()
        ]
        counts: dict[str, int] = defaultdict(int)
        for d in sector_dominance(sec_rows):
            counts[d.constructor] += 1
        out["sector_dominance_count"] = dict(counts)

    return out


def build_season_snapshot(year: int, db: DBSession) -> dict | None:
    """Roll every ingested weekend of `year` up into one per-constructor season view.
    Returns None when the year has no weekends."""
    weekends = db.exec(
        select(RaceWeekend).where(RaceWeekend.year == year).order_by(RaceWeekend.round.asc())
    ).all()
    if not weekends:
        return None

    pace_vals: dict[str, list] = defaultdict(list)
    quali_vals: dict[str, list] = defaultdict(list)
    top_speed_vals: dict[str, list] = defaultdict(list)
    deg_vals: dict[str, list] = defaultdict(list)
    sector_totals: dict[str, int] = defaultdict(int)
    pace_trend: dict[str, list] = defaultdict(list)
    quali_trend: dict[str, list] = defaultdict(list)
    cumulative_trend: dict[str, list] = defaultdict(list)
    rounds_with_data: dict[str, set] = defaultdict(set)
    rounds_meta: list[dict] = []

    for w in weekends:
        sessions = db.exec(select(Session).where(Session.weekend_id == w.id)).all()
        dc_map = _driver_constructor_map(db, [s.id for s in sessions])
        m = _weekend_metrics(db, dc_map, sessions)
        # A round that has produced no pace or qualifying figure is not a round yet: listing it made
        # the by-round charts hold every team's line flat into a race that had not happened.
        if m["pace_gap"] or m["quali_gap_pct"]:
            rounds_meta.append({"round": w.round, "event_name": w.event_name})

        for c, v in m["pace_gap"].items():
            pace_vals[c].append((w.round, v))
            pace_trend[c].append({"round": w.round, "value": v})
            rounds_with_data[c].add(w.round)
        for c, v in m["quali_gap_pct"].items():
            quali_vals[c].append((w.round, v))
            quali_trend[c].append({"round": w.round, "value": v})
            rounds_with_data[c].add(w.round)
        for c, v in m["top_speed_deficit_kmh"].items():
            top_speed_vals[c].append(v)
        for c, v in m["tyre_deg"].items():
            deg_vals[c].extend(v)  # (compound, slope, n_laps) per fit; reduced on a reference compound below
        for c, v in m["sector_dominance_count"].items():
            sector_totals[c] += v

        # Combined competitiveness this round: the SAME 0.6/0.4 normalized blend that drives
        # the overall ranking, computed per round. overall_ranking's score is exactly
        # RACE_WEIGHT*norm(pace) + QUALI_WEIGHT*norm(quali) (one-metric fallback included).
        for c, sc in overall_ranking(m["pace_gap"], m["quali_gap_pct"]).items():
            cumulative_trend[c].append({"round": w.round, "value": sc["score"]})

    constructors = set().union(pace_vals, quali_vals, top_speed_vals, deg_vals, sector_totals)
    total_rounds = len(rounds_meta)

    # Tyre wear is compared on ONE reference compound (the one the field ran the most laps on),
    # so a team's number reflects its car, not which tyre it happened to run. Median over that
    # compound's fits is robust to a stray short-stint slope.
    ref_compound = _reference_compound(deg_vals)
    current_round = rounds_meta[-1]["round"] if rounds_meta else weekends[-1].round

    pace_means = {c: weighted_aggregate(pace_vals[c], current_round)["mean"] for c in constructors}
    quali_means = {c: weighted_aggregate(quali_vals[c], current_round)["mean"] for c in constructors}
    ranking = overall_ranking(pace_means, quali_means)
    blended_gap = _blended_gap_s(pace_means, ranking)
    unranked = len(constructors) + 1
    # Rank movement per Gap-by-round tab, from the SAME per-round values the chart draws.
    form = {
        "pace": form_movement(pace_vals, current_round),
        "quali": form_movement(quali_vals, current_round),
        "cumulative": form_movement(
            {c: [(t["round"], t["value"]) for t in ts] for c, ts in cumulative_trend.items()}, current_round
        ),
    }

    rows = []
    for c in sorted(constructors, key=lambda c: ranking.get(c, {}).get("rank", unranked)):
        ts = aggregate(top_speed_vals[c])
        rows.append(
            {
                "constructor": c,
                "overall_rank": ranking.get(c, {}).get("rank"),
                "overall_gap_s": blended_gap.get(c),
                "pace_gap": weighted_aggregate(pace_vals[c], current_round),
                "quali_gap_pct": weighted_aggregate(quali_vals[c], current_round),
                "top_speed_deficit_kmh": ts["mean"],
                "top_speed_deficit_mph": ts["mean"] * _KMH_TO_MPH if ts["mean"] is not None else None,
                "sector_dominance_count": sector_totals.get(c, 0),
                "tyre_deg_s_per_lap": _tyre_deg_on_ref(deg_vals[c], ref_compound),
                "trend": {"pace": pace_trend.get(c, []), "quali": quali_trend.get(c, []), "cumulative": cumulative_trend.get(c, [])},
                "form": {m: form[m].get(c) for m in form},
                "confidence": confidence(len(rounds_with_data.get(c, set())), total_rounds),
            }
        )

    return {"year": year, "rounds": rounds_meta, "constructors": rows}


# Serving budget per constructor for the season scatter. With multiple representative laps per
# driver per weekend stored (ingest/accel_samples._LAPS_PER_DRIVER), a full season pools far
# more points than the chart needs or the payload should carry (9 rounds x ~2 drivers x 5 laps
# x ~150 surviving samples is ~15k/team). A deterministic every-Kth stride keeps the cloud's
# speed/round spread while bounding the response; the DB keeps full precision for anything that
# wants it later.
_MAX_SCATTER_POINTS_PER_TEAM = 2000


def _stride_cap(points: list, max_n: int) -> list:
    """Deterministically thin `points` to at most `max_n` via an even stride, preserving order.
    Pure so it's unit-testable without a DB session."""
    if len(points) <= max_n:
        return points
    stride = -(-len(points) // max_n)  # ceil division: smallest stride that fits within max_n
    return points[::stride]


def build_season_accel_by_round(year: int, db: DBSession) -> dict[int, dict[str, list[list[float]]]]:
    """{round: {constructor: [[speed_kmh, longitudinal_accel_ms2], ...]}} from AccelSample (up to a
    handful of representative race laps per driver per weekend, already filtered to
    full-throttle/no-brake/low-lateral-g). The one reader of AccelSample for the season: the pooled
    scatter below and the per-round deployment form are both built from it."""
    weekends = db.exec(
        select(RaceWeekend).where(RaceWeekend.year == year).order_by(RaceWeekend.round.asc())
    ).all()
    out: dict[int, dict[str, list[list[float]]]] = {}
    for w in weekends:
        race = db.exec(
            select(Session).where(Session.weekend_id == w.id, Session.session_type == "R")
        ).first()
        if race is None:
            continue
        per_team: dict[str, list[list[float]]] = defaultdict(list)
        for s in db.exec(select(AccelSample).where(AccelSample.session_id == race.id)).all():
            if not s.constructor:
                continue
            per_team[s.constructor].extend(
                [sp, ac] for sp, ac in zip(s.speed_kmh_json or [], s.longitudinal_accel_ms2_json or [])
            )
        if per_team:
            out[w.round] = dict(per_team)
    return out


def build_season_accel_scatter(
    year: int, db: DBSession, by_round: dict[int, dict[str, list[list[float]]]] | None = None
) -> dict[str, list[list[float]]]:
    """Pooled (speed_kmh, longitudinal_accel_ms2) points per constructor across every ingested
    race this season. Raw pooling capped by a deterministic stride, not a per-round mean or trend
    line: the scatter's shape across the season IS the visualization. Pass `by_round` to reuse an
    already-built read."""
    if by_round is None:
        by_round = build_season_accel_by_round(year, db)
    out: dict[str, list[list[float]]] = defaultdict(list)
    for rnd in sorted(by_round):
        for team, pts in by_round[rnd].items():
            out[team].extend(pts)
    return {team: _stride_cap(pts, _MAX_SCATTER_POINTS_PER_TEAM) for team, pts in out.items()}
