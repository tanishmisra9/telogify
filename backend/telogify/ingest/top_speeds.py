"""Per-lap race top speeds (main race only), for the weekend page's Top speeds card.

Clean green-flag laps only (`select_clean_laps`, the pace chart's filter), each lap's highest sampled
car-data speed, and the lap's gap to the car ahead (`analysis.top_speeds.lap_gap`). An optional table:
a failed or empty read never deletes rows already stored.
"""

import logging

import pandas as pd
from sqlmodel import Session as DBSession
from sqlmodel import delete, select

from telogify.analysis.top_speeds import lap_gap
from telogify.ingest.loader import WeekendData
from telogify.ingest.segment import select_clean_laps
from telogify.ingest.stints import compute_gaps_to_car_ahead, lap_positions
from telogify.models import LapTopSpeed, Session

logger = logging.getLogger(__name__)


def extract_lap_top_speeds(session) -> list[dict]:
    """Rows of driver, lap, top_speed_kmh, gap_ahead_s for every clean lap with readable car data."""
    laps = session.laps
    if len(laps) == 0:
        return []
    gaps = compute_gaps_to_car_ahead(lap_positions(laps))
    rows = []
    for _, lap in select_clean_laps(session).iterlaps():
        try:
            speed = lap.get_car_data()["Speed"].max()
        except Exception:  # noqa: BLE001 - one lap's unreadable car data (Monaco tunnel) must not drop the rest
            continue
        if pd.isna(speed) or speed <= 0:
            continue
        driver, n = lap["Driver"], int(lap["LapNumber"])
        rows.append({"driver": driver, "lap": n, "top_speed_kmh": float(speed), "gap_ahead_s": lap_gap(gaps, driver, n)})
    return rows


def write_lap_top_speeds(db: DBSession, session_id: int, rows: list[dict]) -> None:
    """Replace a session's rows (no commit). Callers skip this on an empty read."""
    db.exec(delete(LapTopSpeed).where(LapTopSpeed.session_id == session_id))
    for r in rows:
        db.add(LapTopSpeed(session_id=session_id, **r))


def store_lap_top_speeds(data: WeekendData, db: DBSession) -> None:
    ses = data.sessions.get("R")
    if ses is None:
        return
    row = db.exec(
        select(Session).where(Session.weekend_id == data.weekend.id, Session.session_type == "R")
    ).first()
    if row is None:
        return
    try:
        rows = extract_lap_top_speeds(ses)
    except Exception:  # noqa: BLE001 - optional table: never break the ingest
        logger.warning("top speed extraction failed; keeping existing rows", exc_info=True)
        return
    if not rows:
        return  # a degraded read must never wipe a good card
    write_lap_top_speeds(db, row.id, rows)
    db.commit()
