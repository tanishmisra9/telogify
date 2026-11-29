"""Race top speeds: the tow-proxy gap rule, the per-driver summary, the extractor, the store's
optional-table rule, the backfill, the route and the CLI."""

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from fastf1.core import Lap, Telemetry
from fastf1_fakes import fake_session, lap_row
from sqlmodel import Session, select
from test_cli import plain
from typer.testing import CliRunner

from telogify import cli, pipeline
from telogify.analysis.top_speeds import NEAR_CAR_AHEAD_S, is_near_car_ahead, lap_gap, summarize
from telogify.api.main import app
from telogify.db import get_session
from telogify.ingest.loader import WeekendData
from telogify.ingest.top_speeds import extract_lap_top_speeds, store_lap_top_speeds
from telogify.models import LapTopSpeed, RaceWeekend, SessionResult
from telogify.models import Session as SessionRow

# ---- pure rules ------------------------------------------------------------------------------


def test_lap_gap_takes_the_smaller_of_the_two_line_crossings():
    gaps = {("A", 4): 2.0, ("A", 5): 0.7}
    assert lap_gap(gaps, "A", 5) == 0.7
    assert lap_gap({("A", 4): 0.4, ("A", 5): 3.0}, "A", 5) == 0.4


def test_lap_gap_uses_whichever_crossing_is_known_and_none_when_neither_is():
    assert lap_gap({("A", 5): 1.5}, "A", 5) == 1.5
    assert lap_gap({("A", 4): 1.5, ("A", 5): None}, "A", 5) == 1.5
    assert lap_gap({("A", 4): None, ("A", 5): None}, "A", 5) is None  # the leader: no car ahead
    assert lap_gap({}, "A", 5) is None


def test_a_negative_gap_is_ignored_never_read_as_a_tow():
    assert lap_gap({("A", 4): -0.3, ("A", 5): 3.0}, "A", 5) == 3.0
    assert lap_gap({("A", 4): -0.3}, "A", 5) is None
    assert lap_gap({("A", 4): 0.0}, "A", 5) == 0.0  # level at the line is a real (zero) gap


def test_near_car_ahead_is_inclusive_at_the_threshold_and_false_without_a_gap():
    assert NEAR_CAR_AHEAD_S == 1.0
    assert is_near_car_ahead(1.0)
    assert not is_near_car_ahead(1.0001)
    assert not is_near_car_ahead(None)


def _row(driver, lap, kmh, gap=None):
    return {"driver": driver, "lap": lap, "top_speed_kmh": kmh, "gap_ahead_s": gap}


def test_summarize_sorts_by_median_and_reports_the_race_max(monkeypatch):
    monkeypatch.setattr("telogify.analysis.top_speeds.MIN_LAPS_FOR_RANK", 3)
    out = summarize(
        [
            _row("SLO", 1, 330.0), _row("SLO", 2, 340.0, 0.5), _row("SLO", 3, 362.0),  # median 340, max 362
            _row("FST", 3, 351.0, 2.0), _row("FST", 1, 350.0, 0.9), _row("FST", 2, 352.0),  # median 351
        ]
    )
    assert [d["driver"] for d in out["drivers"]] == ["FST", "SLO"]
    fst, slo = out["drivers"]
    assert (fst["median_kmh"], fst["max_kmh"], fst["fastest_lap"]) == (351.0, 352.0, 2)
    assert [lap["lap"] for lap in fst["laps"]] == [1, 2, 3]  # lap order, whatever the input order
    assert (fst["n_laps"], fst["n_near"]) == (3, 1)
    assert fst["laps"][0]["near_car_ahead"] and not fst["laps"][2]["near_car_ahead"]
    assert slo["max_mph"] == pytest.approx(362.0 * 0.621371)
    assert out["race_max"] == {"driver": "SLO", "kmh": 362.0, "mph": pytest.approx(362 * 0.621371), "lap": 3}


def test_summarize_breaks_ties_stably_and_picks_the_earliest_fastest_lap(monkeypatch):
    monkeypatch.setattr("telogify.analysis.top_speeds.MIN_LAPS_FOR_RANK", 1)
    out = summarize([_row("B", 1, 340.0), _row("A", 1, 340.0), _row("A", 2, 340.0)])
    assert [d["driver"] for d in out["drivers"]] == ["A", "B"]
    assert out["drivers"][0]["fastest_lap"] == 1


def test_a_driver_with_too_few_laps_is_listed_last_and_flagged():
    rows = [_row("FEW", n, 360.0) for n in range(1, 5)] + [_row("OK", n, 330.0) for n in range(1, 6)]
    out = summarize(rows)
    assert [(d["driver"], d["few_laps"]) for d in out["drivers"]] == [("OK", False), ("FEW", True)]
    assert out["race_max"]["driver"] == "FEW"  # still the fastest lap of the race: a fact, not a ranking


def test_summarize_of_nothing():
    assert summarize([]) == {"drivers": [], "race_max": None}


# ---- extractor -------------------------------------------------------------------------------


def _car(peak: float) -> Telemetry:
    t = pd.to_timedelta(np.arange(5) * 0.24, unit="s")
    speed = np.maximum(0.0, peak - np.array([120.0, 40.0, 0.0, 20.0, 200.0]))  # max is exactly `peak`
    return Telemetry({"Time": t, "SessionTime": t, "Speed": speed})


def _race():
    """Two cars, 4 laps. B runs 0.6 s behind A. Lap 1 is never accurate; A pits at the end of lap 3."""
    rows = []
    for n in range(1, 5):
        rows.append(lap_row("A", n, 90.0, position=1, start_s=(n - 1) * 90.0, accurate=n > 1, pit_in=n == 3))
        rows.append(lap_row("B", n, 90.0, position=2, start_s=(n - 1) * 90.0 + 0.6, accurate=n > 1))
    return fake_session(rows)


def _patch_car_data(monkeypatch, peaks: dict[tuple[str, int], float | None]):
    def get_car_data(self, **_kw):
        peak = peaks[(self["Driver"], int(self["LapNumber"]))]
        if peak is None:
            raise ValueError("no car data")
        return _car(peak)

    monkeypatch.setattr(Lap, "get_car_data", get_car_data)


def test_extractor_reads_clean_laps_only_with_each_laps_gap(monkeypatch):
    _patch_car_data(monkeypatch, {(d, n): 330.0 + n for d in "AB" for n in range(1, 5)})
    rows = extract_lap_top_speeds(_race())
    got = {(r["driver"], r["lap"]): r for r in rows}
    # lap 1 (not accurate) and A's in-lap 3 are dropped
    assert sorted(got) == [("A", 2), ("A", 4), ("B", 2), ("B", 3), ("B", 4)]
    assert got[("B", 3)]["top_speed_kmh"] == 333.0
    assert got[("B", 3)]["gap_ahead_s"] == pytest.approx(0.6)
    assert got[("A", 2)]["gap_ahead_s"] is None  # the leader


def test_extractor_skips_a_lap_whose_car_data_fails_or_reads_zero(monkeypatch):
    peaks = {(d, n): 330.0 for d in "AB" for n in range(1, 5)}
    peaks[("B", 2)] = None
    peaks[("B", 3)] = 0.0
    _patch_car_data(monkeypatch, peaks)
    got = {(r["driver"], r["lap"]) for r in extract_lap_top_speeds(_race())}
    assert ("B", 2) not in got and ("B", 3) not in got and ("B", 4) in got


def test_extractor_on_an_empty_session():
    assert extract_lap_top_speeds(fake_session([])) == []


# ---- store, backfill, route, CLI -------------------------------------------------------------


def _weekend(db, year=2034):
    wk = RaceWeekend(year=year, round=1, circuit_name="X", country="Y", event_name="Z GP")
    db.add(wk)
    db.commit()
    db.refresh(wk)
    race = SessionRow(weekend_id=wk.id, session_type="R", status="loaded")
    db.add(race)
    db.commit()
    db.refresh(race)
    return wk, race


def test_store_is_idempotent_race_only_and_an_empty_read_keeps_the_rows(test_engine, monkeypatch):
    _patch_car_data(monkeypatch, {(d, n): 330.0 for d in "AB" for n in range(1, 5)})
    with Session(test_engine) as db:
        wk, _ = _weekend(db)
        data = WeekendData(weekend=wk, sessions={"R": _race()})
        store_lap_top_speeds(data, db)
        n = len(db.exec(select(LapTopSpeed)).all())
        assert n == 5  # wrote rows, so the idempotency check below is not vacuous
        store_lap_top_speeds(data, db)
        assert len(db.exec(select(LapTopSpeed)).all()) == n

        store_lap_top_speeds(WeekendData(weekend=wk, sessions={"SPRINT": _race()}), db)
        assert len(db.exec(select(LapTopSpeed)).all()) == n

        # a degraded read (no car data at all) and a read that raises both leave the card alone
        _patch_car_data(monkeypatch, {(d, k): None for d in "AB" for k in range(1, 5)})
        store_lap_top_speeds(data, db)
        assert len(db.exec(select(LapTopSpeed)).all()) == n
        broken = WeekendData(weekend=wk, sessions={"R": object()})  # no .laps: extraction raises
        store_lap_top_speeds(broken, db)
        assert len(db.exec(select(LapTopSpeed)).all()) == n


def test_refresh_writes_only_a_real_read_and_a_dry_run_writes_nothing(test_engine, monkeypatch):
    monkeypatch.setattr(pipeline, "engine", test_engine)
    with Session(test_engine) as db:
        _weekend(db, year=2035)
    with pytest.raises(RuntimeError):
        pipeline.run_refresh_top_speeds(2035, 9)

    _patch_car_data(monkeypatch, {(d, n): 330.0 for d in "AB" for n in range(1, 5)})
    monkeypatch.setattr(pipeline, "load_race_for_backfill", lambda y, r: _race())
    assert len(pipeline.run_refresh_top_speeds(2035, 1, dry_run=True)) == 5
    with Session(test_engine) as db:
        assert db.exec(select(LapTopSpeed)).all() == []
    assert len(pipeline.run_refresh_top_speeds(2035, 1)) == 5
    with Session(test_engine) as db:
        assert len(db.exec(select(LapTopSpeed)).all()) == 5

    monkeypatch.setattr(pipeline, "load_race_for_backfill", lambda y, r: None)
    assert pipeline.run_refresh_top_speeds(2035, 1) is None
    with Session(test_engine) as db:
        assert len(db.exec(select(LapTopSpeed)).all()) == 5


@pytest.fixture
def api(test_engine):
    def override():
        with Session(test_engine) as s:
            yield s

    app.dependency_overrides[get_session] = override
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_route_serves_the_summary_with_constructors(test_engine, api):
    with Session(test_engine) as db:
        _, race = _weekend(db, year=2036)
        db.add(SessionResult(session_id=race.id, position=1, driver="A", constructor="Ferrari"))
        db.add(LapTopSpeed(session_id=race.id, driver="A", lap=2, top_speed_kmh=340.0, gap_ahead_s=0.8))
        db.add(LapTopSpeed(session_id=race.id, driver="B", lap=2, top_speed_kmh=350.0))
        db.commit()
    body = api.get("/weekends/2036/1/race-top-speeds").json()
    assert body["near_gap_s"] == 1.0
    assert [d["driver"] for d in body["drivers"]] == ["B", "A"]
    assert body["drivers"][1]["constructor"] == "Ferrari" and body["drivers"][0]["constructor"] is None
    assert body["drivers"][1]["laps"] == [{"lap": 2, "kmh": 340.0, "near_car_ahead": True}]
    assert body["race_max"]["driver"] == "B"


def test_route_without_a_race_is_empty(test_engine, api):
    with Session(test_engine) as db:
        wk = RaceWeekend(year=2037, round=1, circuit_name="X", country="Y", event_name="Z GP")
        db.add(wk)
        db.commit()
    assert api.get("/weekends/2037/1/race-top-speeds").json()["drivers"] == []
    assert api.get("/weekends/2037/2/race-top-speeds").status_code == 404


def test_cli_prints_the_summary_or_says_nothing_was_written(monkeypatch):
    runner = CliRunner()
    monkeypatch.setattr(pipeline, "run_refresh_top_speeds", lambda y, r, dry_run=False: None)
    assert "nothing written" in plain(runner.invoke(cli.app, ["refresh-top-speeds", "2026", "5"]).output)

    rows = [_row("A", 1, 340.0, 0.5), _row("A", 2, 350.0)]
    monkeypatch.setattr(pipeline, "run_refresh_top_speeds", lambda y, r, dry_run=False: rows)
    out = plain(runner.invoke(cli.app, ["refresh-top-speeds", "2026", "5", "--dry-run"]).output)
    assert "A  median 345  max 350 km/h  (1/2 laps near the car ahead)" in out
    assert "2 laps would be written" in out
    assert "2 laps written" in plain(runner.invoke(cli.app, ["refresh-top-speeds", "2026", "5"]).output)
