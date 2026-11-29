"""SQLModel tables. Race weekend is the top entity, above session."""

from datetime import datetime

from sqlalchemy import JSON, CheckConstraint, Column, UniqueConstraint
from sqlmodel import Field, SQLModel

from telogify.analysis.race_start import Skip


class RaceWeekend(SQLModel, table=True):
    __tablename__ = "race_weekend"
    __table_args__ = (UniqueConstraint("year", "round", name="uq_weekend_year_round"),)

    id: int | None = Field(default=None, primary_key=True)
    year: int = Field(index=True)
    round: int = Field(index=True)
    circuit_name: str
    country: str
    event_name: str
    # Set once, the first time poll's auto-send fires the real digest for this weekend. The
    # sole guard against sending the same weekend's digest twice across repeat cron ticks.
    digest_sent_at: datetime | None = None


class Session(SQLModel, table=True):
    __tablename__ = "session"
    __table_args__ = (
        UniqueConstraint("weekend_id", "session_type", name="uq_session_weekend_type"),
    )

    id: int | None = Field(default=None, primary_key=True)
    weekend_id: int = Field(foreign_key="race_weekend.id", index=True)
    session_type: str  # FP1/FP2/FP3/Q/SQ/SPRINT/R
    status: str | None = None


class Fingerprint(SQLModel, table=True):
    __tablename__ = "fingerprint"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    driver: str = Field(index=True)
    corner_number: int = Field(index=True)
    brake_point: float | None = None
    trail_brake_dur: float | None = None
    min_speed: float | None = None
    throttle_point: float | None = None
    throttle_ramp: float | None = None
    steer_at_apex: float | None = None
    gear: int | None = None
    clean_lap_count: int = 0
    compound: str | None = None


class StraightSegment(SQLModel, table=True):
    __tablename__ = "straight_segment"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    driver: str = Field(index=True)
    drs_zone_id: int = Field(index=True)
    max_speed_kmh: float | None = None
    trap_speed_kmh: float | None = None


class LapTopSpeed(SQLModel, table=True):
    """Main race only: the highest sampled car-data speed on each clean green-flag lap, plus the gap
    to the car ahead at the timing line (the smaller of the lap's two line crossings; None when no car
    was ahead or the timing had no position). See analysis/top_speeds.py."""

    __tablename__ = "lap_top_speed"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    driver: str = Field(index=True)
    lap: int
    top_speed_kmh: float
    gap_ahead_s: float | None = None


class Stint(SQLModel, table=True):
    __tablename__ = "stint"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    driver: str = Field(index=True)
    stint_number: int
    compound: str | None = None
    lap_start: int | None = None
    lap_end: int | None = None
    avg_pace: float | None = None
    lap_times_json: list = Field(default_factory=list, sa_column=Column(JSON))
    # Tyre age (laps on the current set) aligned index-for-index with lap_times_json,
    # so degradation analysis can regress fuel-corrected time against actual tyre age.
    tyre_ages_json: list = Field(default_factory=list, sa_column=Column(JSON))
    # Gap to the car ahead in seconds (None if unknown, e.g. race leader), aligned
    # index-for-index with lap_times_json, so clean-air pace can exclude dirty-air laps.
    gaps_to_car_ahead_json: list = Field(default_factory=list, sa_column=Column(JSON))


class SessionResult(SQLModel, table=True):
    __tablename__ = "session_result"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    position: int | None = None
    driver: str
    constructor: str | None = None
    gap_to_leader: float | None = None
    total_time_s: float | None = None  # winner's total race time; None for everyone else
    laps: float | None = None
    status: str | None = None
    # Qualifying-segment best times (Q/SQ sessions only; None everywhere else, and None for a
    # segment a driver did not reach, e.g. a Q1-eliminated driver has no q2/q3_time_s).
    q1_time_s: float | None = None
    q2_time_s: float | None = None
    q3_time_s: float | None = None
    # Official starting grid slot (Race/Sprint sessions only), from FastF1's `GridPosition`: unlike the classified
    # qualifying position it covers a car that set no time and includes grid penalties. None when upstream had none.
    grid: int | None = None
    # Lapped finishers only: seconds behind the leader when both had completed this car's last lap (from the lap-end
    # timestamps), i.e. roughly a lap time more than the car's delay at the flag. Kept out of `gap_to_leader`, which agent
    # tools read: a lapped car must never look like a lead-lap gap.
    lapped_gap_s: float | None = None


class SectorBest(SQLModel, table=True):
    __tablename__ = "sector_best"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    driver: str = Field(index=True)
    sector: int  # 1, 2, or 3
    best_time_s: float


class RaceControlEvent(SQLModel, table=True):
    """A notable on-track event from official race control messages: collision, incident,
    penalty, safety car, forced-off, or retirement. One row per car involved (driver is the
    3-letter code, or None for a track-wide event like a safety car)."""

    __tablename__ = "race_control_event"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    lap: int | None = None
    driver: str | None = Field(default=None, index=True)
    kind: str  # collision | incident | penalty | safety_car | forced_off | retirement
    message: str


class QualiCharacter(SQLModel, table=True):
    __tablename__ = "quali_character"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    driver: str = Field(index=True)
    constructor: str | None = None
    lap_time_s: float | None = None
    top_speed_kmh: float | None = None
    min_speed_kmh: float | None = None
    full_throttle_pct: float | None = None
    # {corner_number (str): min_speed_kmh} on this lap, for every corner. The "fastest
    # corner" shown in the car-character table is picked once (the corner where the
    # compared field's speed is highest) so every team is compared through the same
    # corner, not each team's own personal-best corner.
    corner_speeds_json: dict = Field(default_factory=dict, sa_column=Column(JSON))


class DeploymentTrace(SQLModel, table=True):
    """Per-driver ERS deployment / clipping on a representative qualifying lap, inferred from the
    speed trace (F1 broadcasts no battery state). `total_clip_m` / `max_clip_m` compare cars: a car
    that clips more runs out of electrical deployment sooner down the straights and is passable there."""

    __tablename__ = "deployment_trace"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    driver: str = Field(index=True)
    constructor: str | None = None
    top_speed_kmh: float | None = None
    total_clip_m: float = 0.0
    total_depletion_m: float = 0.0
    total_superclip_m: float = 0.0
    max_clip_m: float = 0.0
    max_clip_severity_ms2: float = 0.0
    n_straights: int = 0
    n_clips: int = 0
    # per-straight: start/end, peak, clip_m, depletion_m, superclip_m, drop_kmh, end_reason,
    # is_clip, clip_type, clip_severity_ms2, method
    straights_json: list = Field(default_factory=list, sa_column=Column(JSON))


class QualiTrace(SQLModel, table=True):
    """Per-driver distance-resampled telemetry from the MAIN Qualifying session (Q only, never
    SQ) representative lap, for "The fight to pole". Stores every driver's trace, not just
    P1/P2: the API and frontend currently only serve/render the top two qualifiers, but this
    keeps the door open for comparing more or different drivers later without re-ingesting.

    grid_m/corners_json are duplicated verbatim on every driver row for a session rather than
    normalized into a session-level table, matching this codebase's existing self-contained-row
    style (see DeploymentTrace.straights_json above) -- a session has ~20 rows with a ~100-float
    array each, not worth a join.
    """

    __tablename__ = "quali_trace"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    driver: str = Field(index=True)
    constructor: str | None = None
    lap_time_s: float | None = None
    is_pole: bool = False
    grid_m: list = Field(default_factory=list, sa_column=Column(JSON))
    corners_json: list = Field(default_factory=list, sa_column=Column(JSON))  # [{number, distance_m, letter}]
    # speed_kmh/throttle_pct/delta_s: resampled onto grid_m BY LAP FRACTION, so every point is a
    # driver's real telemetry at that fraction of their own lap (see analysis/quali_trace.py).
    # delta_s is 0.0 throughout for the pole row; the final point is each lap's finish line, so a
    # driver's last delta_s is their true lap-time gap to pole.
    speed_kmh: list = Field(default_factory=list, sa_column=Column(JSON))
    throttle_pct: list = Field(default_factory=list, sa_column=Column(JSON))
    delta_s: list = Field(default_factory=list, sa_column=Column(JSON))


class AccelSample(SQLModel, table=True):
    """Full-throttle, no-brake, low-lateral-g (speed, longitudinal acceleration) points from one
    representative race lap per driver, for the season-wide ERS deployment/harvesting scatter.
    Longitudinal accel is derived the same way as deployment.py's clip detector; lateral accel is
    derived from position curvature (see analysis/kinematics.py) since FastF1 exposes neither
    directly. Data selection follows Mirco Bartolozzi's (fdataanalysis) stated approach."""

    __tablename__ = "accel_sample"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    driver: str = Field(index=True)
    constructor: str | None = None
    # Index-aligned (speed_kmh, longitudinal accel m/s^2) pairs.
    speed_kmh_json: list = Field(default_factory=list, sa_column=Column(JSON))
    longitudinal_accel_ms2_json: list = Field(default_factory=list, sa_column=Column(JSON))


class RaceStart(SQLModel, table=True):
    """Standing-start acceleration off the grid, main race only: seconds from lights out to 100
    and to 200 km/h (cumulative; the 100-200 split is derived at read time). Lights out is a
    single instant shared by the whole field (see analysis/race_start.py), so reaction time is
    included. A driver whose start could not be read cleanly has no row."""

    __tablename__ = "race_start"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    driver: str = Field(index=True)
    constructor: str | None = None
    t_0_100_s: float
    # None on rounds where too few cars reach 200 km/h before the first braking zone (Monaco, Baku).
    t_0_200_s: float | None = None
    # Speed (km/h) after 75 m from the car's own launch; None when it lifted first or the round
    # lacks enough cars with a reading. Carries no reaction time (see analysis/race_start.py).
    v_75m_kmh: float | None = None


class RaceRestart(SQLModel, table=True):
    """A red-flag standing restart of the main race: same figures as `race_start`, one row per timed
    driver per restart (`start_index` 1..n in race order). Kept apart from `race_start` on purpose:
    the weekend card reads only the original start, and only the season ranking reads restarts, so no
    reader of the original can pick one up by a missed filter. See `ingest.race_start.extract_restarts`."""

    __tablename__ = "race_restart"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    start_index: int
    driver: str = Field(index=True)
    constructor: str | None = None
    t_0_100_s: float
    t_0_200_s: float | None = None


class RaceStartSkip(SQLModel, table=True):
    """A driver in a race's classification who is NOT on its start list, and why (main race only).
    Written with `race_start` in one transaction, by the same extraction. `reason` values are the
    `analysis.race_start.Skip` enum; the CHECK lists the same set (tests pin that they match)."""

    __tablename__ = "race_start_skip"
    __table_args__ = (
        CheckConstraint(
            "reason IN (" + ",".join(f"'{s.value}'" for s in Skip) + ")",
            name="ck_race_start_skip_reason",
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    driver: str = Field(index=True)
    constructor: str | None = None
    reason: str


class Attribution(SQLModel, table=True):
    __tablename__ = "attribution"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="session.id", index=True)
    corner_number: int = Field(index=True)
    speed_class: str | None = None  # high/mid/low
    constructor_a: str
    constructor_b: str
    delta_s: float | None = None
    car_pct: float | None = None
    driver_pct: float | None = None
    confidence: float | None = None


class ConstructorIndex(SQLModel, table=True):
    __tablename__ = "constructor_index"

    id: int | None = Field(default=None, primary_key=True)
    weekend_id: int = Field(foreign_key="race_weekend.id", index=True)
    constructor: str = Field(index=True)
    high_score: float | None = None
    mid_score: float | None = None
    low_score: float | None = None
    overall_rank: int | None = None
    lap_deficit_s: float | None = None


class CandidateInsight(SQLModel, table=True):
    __tablename__ = "candidate_insight"

    id: int | None = Field(default=None, primary_key=True)
    weekend_id: int = Field(foreign_key="race_weekend.id", index=True)
    rank: int | None = None
    category: str | None = None
    signal_type: str = Field(index=True)
    magnitude: float | None = None
    confidence: float | None = None
    robustness_score: float | None = None
    source_refs_json: dict | None = Field(default=None, sa_column=Column(JSON))


class Insight(SQLModel, table=True):
    __tablename__ = "insight"

    id: int | None = Field(default=None, primary_key=True)
    weekend_id: int = Field(foreign_key="race_weekend.id", index=True)
    slot: int  # 1-3
    team: str | None = None
    header: str
    explanation_web: str
    explanation_email: str
    source_tool_calls_json: list = Field(default_factory=list, sa_column=Column(JSON))
    model_used: str | None = None  # e.g. "anthropic / claude-sonnet-5", from configured_llm_label()
    prompt_version: str | None = None  # agent.prompts.PROMPT_VERSION at generation time


class QualiInsight(SQLModel, table=True):
    __tablename__ = "quali_insight"

    id: int | None = Field(default=None, primary_key=True)
    weekend_id: int = Field(foreign_key="race_weekend.id", index=True)
    slot: int  # 1-2
    session_type: str = "Q"  # "Q" (main qualifying) or "SQ" (sprint qualifying)
    team: str | None = None
    header: str
    explanation_web: str
    explanation_email: str
    source_tool_calls_json: list = Field(default_factory=list, sa_column=Column(JSON))
    model_used: str | None = None
    prompt_version: str | None = None


class SeasonDeploymentInsight(SQLModel, table=True):
    """One LLM-written verdict per power-unit manufacturer for the season deployment section,
    ranked best-to-worst (rank 1 = best) by analysis/season_deployment.rank_groups_best_to_worst.
    Recomputed idempotently per year: delete + reinsert."""

    __tablename__ = "season_deployment_insight"

    id: int | None = Field(default=None, primary_key=True)
    year: int = Field(index=True)
    rank: int  # 1 = best PU this season
    pu_name: str  # power-unit manufacturer, e.g. "Mercedes"
    works_team: str  # team whose color marks the row
    teams_json: list = Field(default_factory=list, sa_column=Column(JSON))
    header: str
    explanation_web: str
    source_metrics_json: dict = Field(default_factory=dict, sa_column=Column(JSON))
    model_used: str | None = None
    prompt_version: str | None = None


class Subscriber(SQLModel, table=True):
    __tablename__ = "subscriber"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending','confirmed','unsubscribed','bounced','complained')",
            name="ck_subscriber_status",
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    email: str = Field(index=True, unique=True)  # normalized: trimmed + lowercased
    followed_constructor: str | None = None
    created_at: datetime = Field(default_factory=datetime.utcnow)

    # States and allowed moves live in subscriber_status.py; the CHECK above mirrors them.
    status: str = Field(default="pending", index=True)
    confirmed_at: datetime | None = None
    # Only the SHA-256 of the verification token is stored, so a DB dump cannot confirm
    # anyone. Cleared on confirmation, which is what makes the token single-use.
    verify_token_hash: str | None = Field(default=None, index=True, unique=True)
    verify_expires_at: datetime | None = None


class SubscriberAudit(SQLModel, table=True):
    """Append-only consent/security log. Written two ways, both intentional:

    a row-change trigger on `subscriber` (see security_sql.py) records inserts/updates/deletes,
    and the API appends security events that never reach a row at all (rate-limit and captcha
    rejections). Immutability is enforced in the DB by a BEFORE UPDATE OR DELETE trigger that
    raises, not by convention here. Doubles as the rate limiter's store, which is why
    (actor_ip_hash, created_at) and (email, created_at) are indexed.
    """

    __tablename__ = "subscriber_audit"

    id: int | None = Field(default=None, primary_key=True)
    # No FK on purpose: the log has to outlive the row it describes.
    subscriber_id: int | None = Field(default=None, index=True)
    email: str | None = Field(default=None, index=True)  # snapshot, survives deletion
    action: str = Field(index=True)
    old_data: dict | None = Field(default=None, sa_column=Column(JSON))
    new_data: dict | None = Field(default=None, sa_column=Column(JSON))
    actor_key: str | None = None  # the app.actor_key GUC at the time
    actor_ip_hash: str | None = Field(default=None, index=True)  # HMAC, never a raw IP
    actor_user_agent: str | None = None
    created_at: datetime = Field(default_factory=datetime.utcnow, index=True)
