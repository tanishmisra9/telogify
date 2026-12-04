import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from telogify.api.main import app
from telogify.db import get_session
from telogify.models import (
    Insight,
    QualiCharacter,
    QualiInsight,
    RaceStart,
    RaceStartSkip,
    RaceWeekend,
    SeasonDeploymentInsight,
    SectorBest,
    Session as SessionRow,
    SessionResult,
    StraightSegment,
    Stint,
)


@pytest.fixture
def client(test_engine):
    def override():
        with Session(test_engine) as s:
            yield s

    app.dependency_overrides[get_session] = override
    with Session(test_engine) as db:
        wk = RaceWeekend(
            year=2025, round=11, circuit_name="Spielberg", country="Austria",
            event_name="Austrian Grand Prix",
        )
        db.add(wk)
        db.commit()
        db.refresh(wk)

        fp1 = SessionRow(weekend_id=wk.id, session_type="FP1", status="loaded")
        quali = SessionRow(weekend_id=wk.id, session_type="Q", status="loaded")
        race = SessionRow(weekend_id=wk.id, session_type="R", status="loaded")
        db.add(fp1)
        db.add(quali)
        db.add(race)
        db.commit()
        db.refresh(fp1)
        db.refresh(quali)
        db.refresh(race)

        db.add(SessionResult(session_id=race.id, position=1, driver="NOR", constructor="McLaren", gap_to_leader=0.0, laps=71.0, status="Finished"))
        db.add(SessionResult(session_id=race.id, position=2, driver="LEC", constructor="Ferrari", gap_to_leader=2.5, laps=71.0, status="Finished", lapped_gap_s=9.9))  # a stray lapped gap on a lead-lap car must not be served
        db.add(SessionResult(session_id=race.id, position=3, driver="ALO", constructor="Aston Martin", gap_to_leader=None, laps=68.0, status="Lapped", lapped_gap_s=104.2))
        db.add(Stint(session_id=race.id, driver="NOR", stint_number=1, compound="MEDIUM", lap_start=1, lap_end=20, avg_pace=70.1, lap_times_json=[70.5, 70.0, 69.9], tyre_ages_json=[1, 2, 3]))
        db.add(Stint(
            session_id=race.id, driver="LEC", stint_number=1, compound="MEDIUM", lap_start=1, lap_end=6,
            avg_pace=92.25, lap_times_json=[92.0, 92.1, 92.2, 92.3, 92.4, 92.5], tyre_ages_json=[1, 2, 3, 4, 5, 6],
        ))

        # Practice: sectors + top speeds (FP1). LEC quicker in S1, NOR quicker in S2.
        db.add(SectorBest(session_id=fp1.id, driver="NOR", sector=1, best_time_s=30.0))
        db.add(SectorBest(session_id=fp1.id, driver="LEC", sector=1, best_time_s=29.8))
        db.add(SectorBest(session_id=fp1.id, driver="NOR", sector=2, best_time_s=40.0))
        db.add(SectorBest(session_id=fp1.id, driver="LEC", sector=2, best_time_s=40.2))
        db.add(StraightSegment(session_id=fp1.id, driver="NOR", drs_zone_id=0, max_speed_kmh=320.0, trap_speed_kmh=318.0))
        db.add(StraightSegment(session_id=fp1.id, driver="LEC", drs_zone_id=0, max_speed_kmh=325.0, trap_speed_kmh=322.0))

        # Qualifying: car character + sector dominance. LEC quicker in S1 here too.
        db.add(SectorBest(session_id=quali.id, driver="NOR", sector=1, best_time_s=29.5))
        db.add(SectorBest(session_id=quali.id, driver="LEC", sector=1, best_time_s=29.3))
        db.add(QualiCharacter(
            session_id=quali.id, driver="NOR", constructor="McLaren", lap_time_s=80.0,
            top_speed_kmh=320.0, min_speed_kmh=90.0, full_throttle_pct=0.55,
            corner_speeds_json={"5": 230.0},
        ))
        db.add(QualiCharacter(
            session_id=quali.id, driver="LEC", constructor="Ferrari", lap_time_s=79.8,
            top_speed_kmh=315.0, min_speed_kmh=95.0, full_throttle_pct=0.62,
            corner_speeds_json={"5": 245.0},
        ))
        # 4 more teams, slowest last, so top-N trimming has something to trim.
        for driver, constructor, lap_time in [
            ("ALB", "Williams", 81.0),
            ("GAS", "Alpine", 81.5),
            ("BOR", "Audi", 82.0),
            ("ALO", "Aston Martin", 82.5),
        ]:
            db.add(QualiCharacter(
                session_id=quali.id, driver=driver, constructor=constructor, lap_time_s=lap_time,
                top_speed_kmh=310.0, min_speed_kmh=90.0, full_throttle_pct=0.5,
                corner_speeds_json={"5": 220.0},
            ))

        db.add(Insight(weekend_id=wk.id, slot=1, header="H1", explanation_web="W1", explanation_email="E1", source_tool_calls_json=[]))
        db.add(QualiInsight(weekend_id=wk.id, slot=1, team="Ferrari", header="QH1", explanation_web="QW1", explanation_email="QE1", source_tool_calls_json=[]))
        db.commit()
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_list_weekends(client):
    r = client.get("/weekends")
    assert r.status_code == 200
    assert r.json()[0]["event_name"] == "Austrian Grand Prix"


def test_a_weekend_with_no_loaded_session_is_not_listed_as_analysed(client, test_engine, monkeypatch):
    """Ingest creates the RaceWeekend row before any session loads, so an unraced round has a row."""
    from datetime import datetime

    from telogify.analysis.schedule import Event
    from telogify.api import routes

    with Session(test_engine) as db:
        db.add(RaceWeekend(year=2025, round=12, circuit_name="X", country="Y", event_name="Unraced GP"))
        db.commit()
    assert [w["round"] for w in client.get("/weekends").json()] == [11]

    events = (Event(round=12, name="Unraced GP", date=datetime(2025, 8, 1), country="Y", location="X"),)
    monkeypatch.setattr(routes, "_schedule_events", lambda year: events)
    by_round = {r["round"]: r for r in client.get("/season/2025/weekends").json()}
    assert by_round[11]["ingested"] is True
    assert by_round[12]["ingested"] is False

    # The season rollups must not draw a round that has produced nothing.
    assert [r["round"] for r in client.get("/season/2025").json()["rounds"]] == [11]
    assert [r["round"] for r in client.get("/season/2025/race-start").json()["rounds"]] == [11]


def test_weekend_detail_404(client, monkeypatch):
    # Round not ingested AND not on the (monkeypatched, so no live FastF1 call) calendar either.
    from telogify.api import routes

    monkeypatch.setattr(routes, "_schedule_events", lambda year: ())
    assert client.get("/weekends/1999/1").status_code == 404


def test_weekend_detail_falls_back_to_schedule_for_unraced_round(client, monkeypatch):
    """A round not yet ingested but on the season calendar still renders (as a "coming soon"
    shape) instead of 404ing, so the weekend page can show it with a countdown."""
    from datetime import datetime

    from telogify.analysis.schedule import Event
    from telogify.api import routes

    events = (
        Event(round=12, name="Future GP", date=datetime(2025, 8, 1), country="Neverland", location="Nowhere City"),
    )
    monkeypatch.setattr(routes, "_schedule_events", lambda year: events if year == 2025 else ())
    r = client.get("/weekends/2025/12")
    assert r.status_code == 200
    assert r.json() == {
        "id": None,
        "year": 2025,
        "round": 12,
        "event_name": "Future GP",
        "circuit_name": "Nowhere City",
        "country": "Neverland",
        "race_laps": None,
    }


def test_weekend_detail_includes_race_laps(client):
    """race_laps is the WINNER's classified laps (fixture seeds NOR at position 1, 71.0 laps),
    never a non-winner's -- a retiree's count is a known FastF1 undercount."""
    body = client.get("/weekends/2025/11").json()
    assert body["race_laps"] == 71


def test_insights(client):
    r = client.get("/weekends/2025/11/insights")
    assert [i["header"] for i in r.json()] == ["H1"]


def test_quali_insights(client):
    r = client.get("/weekends/2025/11/quali-insights")
    assert r.json() == [{"slot": 1, "team": "Ferrari", "header": "QH1", "explanation_web": "QW1"}]


def test_quali_insights_filters_by_session(client, test_engine):
    """Q and SQ insights share the QualiInsight table -- ?session must scope to one, never
    surfacing the other's rows under the wrong label."""
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        db.add(QualiInsight(
            weekend_id=wk.id, slot=1, session_type="SQ", team="McLaren",
            header="SQH1", explanation_web="SQW1", explanation_email="SQE1",
        ))
        db.commit()

    r_q = client.get("/weekends/2025/11/quali-insights?session=Q")
    assert [i["header"] for i in r_q.json()] == ["QH1"]

    r_sq = client.get("/weekends/2025/11/quali-insights?session=SQ")
    assert [i["header"] for i in r_sq.json()] == ["SQH1"]


def test_quali_insights_rejects_invalid_session(client):
    r = client.get("/weekends/2025/11/quali-insights?session=R")
    assert r.status_code == 422


def test_latest_insight_picks_recent_weekend_slot1(client, test_engine):
    # Fixture seeds 2025 R11 (H1). Add a newer weekend with two insights; latest = its slot 1.
    with Session(test_engine) as db:
        wk = RaceWeekend(year=2026, round=2, circuit_name="X", country="Y", event_name="New GP")
        db.add(wk)
        db.commit()
        db.refresh(wk)
        db.add(Insight(weekend_id=wk.id, slot=2, header="secondary", explanation_web="w2", explanation_email="e2", source_tool_calls_json=[]))
        db.add(Insight(weekend_id=wk.id, slot=1, header="primary", explanation_web="w1", explanation_email="e1", source_tool_calls_json=[]))
        db.commit()
    body = client.get("/insights/latest").json()
    assert body["event_name"] == "New GP"
    assert body["slot"] == 1
    assert body["header"] == "primary"


def test_next_race_picks_soonest_future(client, monkeypatch):
    from datetime import datetime, timedelta

    from telogify.analysis.schedule import Event
    from telogify.api import routes

    now = datetime.utcnow()
    events = (
        Event(round=1, name="Past GP", date=now - timedelta(days=30)),
        Event(round=9, name="Silverstone", date=now + timedelta(days=10)),
        Event(round=10, name="Hungaroring", date=now + timedelta(days=30)),
    )
    monkeypatch.setattr(routes, "_schedule_events", lambda year: events if year == now.year else ())
    body = client.get("/next-race").json()
    assert body["event_name"] == "Silverstone"
    assert body["round"] == 9
    assert body["date_utc"].endswith("Z")


def test_pace(client):
    data = client.get("/weekends/2025/11/pace").json()
    # Median-ranked, lap 1 excluded: the single canonical ranking, shared with the agent.
    assert "drivers" in data and "constructors" in data
    assert data["rank_metric"] == "median"
    assert data["excludes_lap_1"] is True
    drivers = {d["id"]: d for d in data["drivers"]}
    assert set(drivers) == {"NOR", "LEC"}
    assert drivers["NOR"]["team"] == "McLaren"
    assert drivers["NOR"]["gap_to_fastest_s"] == 0.0
    assert drivers["NOR"]["stats"]["n_laps"] == 2  # lap 1 excluded from [70.5, 70.0, 69.9]
    constructors = {c["id"]: c for c in data["constructors"]}
    assert set(constructors) == {"McLaren", "Ferrari"}
    # Both drivers seeded with a single stint -> zero stops, zero spread.
    assert data["stop_counts"] == {"NOR": 0, "LEC": 0}
    assert data["stop_count_spread"] == 0


def test_sessions(client, monkeypatch):
    # session_schedule hits live FastF1; monkeypatch it for a deterministic full-calendar
    # response, same pattern as test_next_race_picks_soonest_future's _schedule_events.
    from telogify.api import routes

    monkeypatch.setattr(
        routes,
        "session_schedule",
        lambda year, round: [
            ("FP1", "Practice 1", None),
            ("FP2", "Practice 2", None),
            ("FP3", "Practice 3", None),
            ("Q", "Qualifying", None),
            ("R", "Race", None),
        ],
    )
    rows = client.get("/weekends/2025/11/sessions").json()
    by_type = {r["session_type"]: r for r in rows}
    assert [r["session_type"] for r in rows] == ["FP1", "FP2", "FP3", "Q", "R"]
    # FP1/Q/R were ingested by the fixture; FP2/FP3 are on the calendar but not yet ingested.
    assert by_type["FP1"]["status"] == "loaded"
    assert by_type["Q"]["status"] == "loaded"
    assert by_type["R"]["status"] == "loaded"
    assert by_type["FP2"]["status"] is None
    assert by_type["FP3"]["status"] is None


def test_sessions_includes_date_utc(client, monkeypatch):
    from datetime import datetime

    from telogify.api import routes

    monkeypatch.setattr(
        routes,
        "session_schedule",
        lambda year, round: [("FP1", "Practice 1", datetime(2025, 6, 27, 11, 30))],
    )
    rows = client.get("/weekends/2025/11/sessions").json()
    assert rows == [{"session_type": "FP1", "status": "loaded", "date_utc": "2025-06-27T11:30:00Z"}]


def test_sessions_falls_back_to_ingested_when_schedule_unavailable(client, monkeypatch):
    from telogify.api import routes

    monkeypatch.setattr(routes, "session_schedule", lambda year, round: [])
    rows = client.get("/weekends/2025/11/sessions").json()
    assert [r["session_type"] for r in rows] == ["FP1", "Q", "R"]
    assert all(r["date_utc"] is None for r in rows)


def test_sessions_reports_unavailable_for_stale_never_ingested_session(client, monkeypatch):
    """A never-ingested session whose scheduled start + _STALE_AFTER has passed reads
    "unavailable" -- the server-derived cancellation-guard fallback."""
    from datetime import datetime, timedelta

    from telogify.api import routes
    from telogify.ingest.loader import _STALE_AFTER

    now = datetime.utcnow()
    monkeypatch.setattr(
        routes,
        "session_schedule",
        lambda year, round: [
            # FP2 is never ingested by the `client` fixture -- stale past its start + buffer.
            ("FP2", "Practice 2", now - _STALE_AFTER - timedelta(minutes=1)),
            # FP3 is also never ingested, but still inside the buffer -- stays null, not
            # "unavailable" (merely running late is not the same as stale/cancelled).
            ("FP3", "Practice 3", now - timedelta(minutes=1)),
            # FP1 IS ingested by the fixture (status "loaded") -- a stale date must never
            # override an already-`loaded` row.
            ("FP1", "Practice 1", now - _STALE_AFTER - timedelta(days=30)),
        ],
    )
    rows = client.get("/weekends/2025/11/sessions").json()
    by_type = {r["session_type"]: r for r in rows}
    assert by_type["FP2"]["status"] == "unavailable"
    assert by_type["FP3"]["status"] is None
    assert by_type["FP1"]["status"] == "loaded"


def test_sessions_returns_schedule_only_when_weekend_not_ingested(client, monkeypatch):
    """No RaceWeekend row exists yet for 2025/12 (the fixture only seeds 2025/11) -- this must
    render the calendar with every session unloaded, not 404 the way it did before the weekend
    row became optional."""
    from datetime import datetime

    from telogify.analysis.schedule import Event
    from telogify.api import routes

    # Round 12 is on the calendar (just not ingested) -- clears the "not ingested AND not on the
    # calendar either" 404 guard.
    monkeypatch.setattr(
        routes, "_schedule_events", lambda year: (Event(round=12, name="X", date=datetime(2099, 3, 1)),)
    )
    monkeypatch.setattr(
        routes,
        "session_schedule",
        lambda year, round: [("FP1", "Practice 1", datetime(2099, 3, 1, 10, 0))],
    )
    r = client.get("/weekends/2025/12/sessions")
    assert r.status_code == 200
    assert r.json() == [{"session_type": "FP1", "status": None, "date_utc": "2099-03-01T10:00:00Z"}]


def test_sessions_404_for_round_not_ingested_and_not_on_calendar(client, monkeypatch):
    """Unlike the case above, round 1 in the year 1999 isn't ingested AND isn't on the (here
    monkeypatched empty, so no live FastF1 call) calendar either -- this must 404 in agreement
    with weekend_detail, not silently answer "zero sessions" for a round that doesn't exist."""
    from telogify.api import routes

    monkeypatch.setattr(routes, "_schedule_events", lambda year: ())
    assert client.get("/weekends/1999/1/sessions").status_code == 404


def test_sectors(client):
    data = client.get("/weekends/2025/11/sectors").json()
    assert data["indicative"] is True
    by_key = {(d["driver"], d["sector"]): d for d in data["drivers"]}
    assert by_key[("LEC", 1)]["best_time_s"] == 29.8
    assert by_key[("LEC", 1)]["constructor"] == "Ferrari"
    assert by_key[("LEC", 1)]["session_type"] == "FP1"

    dominance = {d["sector"]: d for d in data["dominance"]}
    assert dominance[1]["constructor"] == "Ferrari"  # 29.8 < 30.0
    assert dominance[2]["constructor"] == "McLaren"  # 40.0 < 40.2


def test_sectors_excludes_sprint_qualifying(client, test_engine):
    """SQ moved out of Practice's pooled sessions -- its sector bests must not appear here."""
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        sq = SessionRow(weekend_id=wk.id, session_type="SQ", status="loaded")
        db.add(sq)
        db.commit()
        db.refresh(sq)
        db.add(SectorBest(session_id=sq.id, driver="VER", sector=1, best_time_s=1.0))
        db.commit()

    data = client.get("/weekends/2025/11/sectors").json()
    assert all(d["driver"] != "VER" for d in data["drivers"])
    assert "SQ" not in {d["session_type"] for d in data["drivers"]}


def test_topspeeds(client):
    data = client.get("/weekends/2025/11/topspeeds").json()
    assert data["indicative"] is True
    top = data["drivers"][0]
    assert top["driver"] == "LEC"
    assert top["constructor"] == "Ferrari"
    assert top["max_speed_kmh"] == 325.0
    assert abs(top["max_speed_mph"] - 325.0 * 0.621371) < 1e-6


def _add_practice(test_engine, code, nor, lec):
    """Adds a practice session where NOR / LEC set the given (s1, s2, s3)."""
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        ses = SessionRow(weekend_id=wk.id, session_type=code, status="loaded")
        db.add(ses)
        db.commit()
        db.refresh(ses)
        for driver, times in (("NOR", nor), ("LEC", lec)):
            for sector, t in enumerate(times, start=1):
                db.add(SectorBest(session_id=ses.id, driver=driver, sector=sector, best_time_s=t))
        db.add(StraightSegment(session_id=ses.id, driver="NOR", drs_zone_id=0, max_speed_kmh=340.0, trap_speed_kmh=338.0))
        db.commit()


def test_practice_session_filter(client, test_engine):
    _add_practice(test_engine, "FP2", (29.0, 39.0, 20.0), (29.1, 39.1, 20.1))
    for path in ("sectors", "topspeeds"):
        one = client.get(f"/weekends/2025/11/{path}?session=FP1").json()
        assert one["session"] == "FP1"
        assert {d["session_type"] for d in one["drivers"]} == {"FP1"}
        pooled = client.get(f"/weekends/2025/11/{path}").json()
        assert pooled["session"] is None
        assert "FP2" in {d["session_type"] for d in pooled["drivers"]}
        assert client.get(f"/weekends/2025/11/{path}?session=Q").status_code == 422
    empty = client.get("/weekends/2025/11/sectors?session=FP3").json()
    assert empty["session"] == "FP3" and empty["drivers"] == []


def test_practice_ranking_form_is_movement_since_the_previous_session(client, test_engine):
    # FP2: Ferrari ahead. FP3: McLaren ahead by enough to lead the pool too.
    _add_practice(test_engine, "FP2", (29.5, 39.5, 20.5), (29.0, 39.0, 20.0))
    _add_practice(test_engine, "FP3", (28.0, 38.0, 19.0), (29.0, 39.0, 20.0))

    def get(q=""):
        return client.get(f"/weekends/2025/11/practice-ranking{q}").json()

    fp2 = get("?session=FP2")
    assert [r["constructor"] for r in fp2["rows"]] == ["Ferrari", "McLaren"]
    # FP1 has no S3, so nobody was ranked then: no arrow.
    assert fp2["form_from"] == "FP1" and [r["form_places"] for r in fp2["rows"]] == [None, None]

    fp3 = get("?session=FP3")
    assert (fp3["session"], fp3["form_from"], fp3["form_to"]) == ("FP3", "FP2", "FP3")
    assert [(r["constructor"], r["form_places"]) for r in fp3["rows"]] == [("McLaren", 1), ("Ferrari", -1)]

    pooled = get()
    assert (pooled["session"], pooled["form_from"], pooled["form_to"]) == (None, "FP2", "FP3")
    assert [(r["constructor"], r["form_places"]) for r in pooled["rows"]] == [("McLaren", 1), ("Ferrari", -1)]
    assert pooled["rows"][0]["top_speed_mph"] == pytest.approx(340.0 * 0.621371)

    first = get("?session=FP1")
    assert first["form_from"] is None
    assert all(r["rank"] is None for r in first["rows"])


def test_practice_ranking_uses_the_team_driven_for_in_that_session(client, test_engine):
    _add_practice(test_engine, "FP2", (29.0, 39.0, 20.0), (30.0, 40.0, 21.0))
    with Session(test_engine) as db:
        fp2 = db.exec(select(SessionRow).where(SessionRow.session_type == "FP2")).one()
        # NOR drove the Williams in FP2 only; LEC's blank row must fall back to the weekend team.
        db.add(SessionResult(session_id=fp2.id, position=1, driver="NOR", constructor="Williams"))
        db.add(SessionResult(session_id=fp2.id, position=2, driver="LEC", constructor=""))
        db.commit()
    rows = client.get("/weekends/2025/11/practice-ranking?session=FP2").json()["rows"]
    assert [r["constructor"] for r in rows] == ["Williams", "Ferrari"]


def test_practice_ranking_session_not_run(client):
    data = client.get("/weekends/2025/11/practice-ranking?session=FP3").json()
    assert data["rows"] == [] and data["form_from"] is None
    assert client.get("/weekends/2025/11/practice-ranking?session=Q").status_code == 422


def test_quali_character(client):
    data = client.get("/weekends/2025/11/quali-character").json()
    assert data["session_type"] == "Q"
    # 6 teams are seeded (Ferrari, McLaren, Williams, Alpine, Audi, Aston Martin); the
    # slowest (Aston Martin) must be trimmed by TOP_TEAMS_N=5.
    rows = {r["constructor"]: r for r in data["rows"]}
    assert set(rows) == {"Ferrari", "McLaren", "Williams", "Alpine", "Audi"}
    assert "Aston Martin" not in rows
    assert rows["Ferrari"]["driver"] == "LEC"
    # Only corner 5 has any data, so it must be the one picked as "the fastest corner".
    assert data["fastest_corner_number"] == 5

    dominance = {d["sector"]: d for d in data["sector_dominance"]}
    assert dominance[1]["constructor"] == "Ferrari"  # 29.3 < 29.5


def test_degradation(client):
    data = client.get("/weekends/2025/11/degradation").json()
    fits = {f["constructor"]: f for f in data["fits"]}
    assert "Ferrari" in fits
    assert abs(fits["Ferrari"]["slope_s_per_lap"] - 0.1) < 1e-6
    # NOR/McLaren only has 3 laps, below the minimum sample size for a fit.
    assert "McLaren" not in fits


def test_race_start_is_race_only_fastest_first_with_the_split_derived(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(
            select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")
        ).first()
        sprint = SessionRow(weekend_id=wk.id, session_type="SPRINT", status="loaded")
        db.add(sprint)
        db.commit()
        db.refresh(sprint)
        db.add(RaceStart(session_id=race.id, driver="LEC", constructor="Ferrari", t_0_100_s=2.8, t_0_200_s=5.1))
        db.add(RaceStart(session_id=race.id, driver="NOR", constructor="McLaren", t_0_100_s=2.5, t_0_200_s=4.6))
        db.add(RaceStart(session_id=race.id, driver="ALO", constructor="Aston Martin", t_0_100_s=3.0, t_0_200_s=5.5))
        # A sprint start must never leak into the main race card.
        db.add(RaceStart(session_id=sprint.id, driver="VER", constructor="Red Bull", t_0_100_s=2.0, t_0_200_s=4.0))
        db.commit()

    data = client.get("/weekends/2025/11/race-start").json()
    rows = data["rows"]
    assert [r["driver"] for r in rows] == ["NOR", "LEC", "ALO"]  # fastest to 200 first, no sprint row
    assert rows[0]["t_100_200_s"] == pytest.approx(2.1)
    assert rows[0]["v_75m_kmh"] is None and data["to_kmh"] == 200
    # 2025 weekend: the 2026 supply map must not be applied to it.
    assert data["pu_groups"] == []
    assert rows[0]["t_0_200_s"] == pytest.approx(4.6)
    # Starting tyre = first known compound from the driver's stints; ALO has no stint seeded.
    assert [r["compound"] for r in rows] == ["M", "M", None]


def test_race_start_compound_is_none_when_the_first_stint_is_unknown(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(
            select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")
        ).first()
        db.add(RaceStart(session_id=race.id, driver="ALB", constructor="Williams", t_0_100_s=2.6, t_0_200_s=4.9))
        db.add(Stint(session_id=race.id, driver="ALB", stint_number=1, compound="None", lap_start=1, lap_end=5, avg_pace=90.0, lap_times_json=[90.0], tyre_ages_json=[1]))
        db.add(Stint(session_id=race.id, driver="ALB", stint_number=2, compound="HARD", lap_start=6, lap_end=20, avg_pace=90.0, lap_times_json=[90.0], tyre_ages_json=[1]))
        db.commit()
    rows = client.get("/weekends/2025/11/race-start").json()["rows"]
    # Not the second stint's "H": the start tyre is unknown, and must read as unknown.
    assert next(r for r in rows if r["driver"] == "ALB")["compound"] is None


def test_results(client):
    rows = client.get("/weekends/2025/11/results").json()
    assert [r["driver"] for r in rows] == ["NOR", "LEC", "ALO"]
    assert rows[0]["gap_label"] == "leader"
    assert rows[1]["gap_label"] == "+2.5s"
    assert rows[2]["gap_label"] == "+3 Laps"
    assert rows[0]["points"] == 25
    # Numeric gaps for the Finishing order switcher: lead-lap finishers only, interval to the car ahead.
    assert [r["gap_to_leader_s"] for r in rows] == [0.0, 2.5, None]
    assert [r["interval_s"] for r in rows] == [None, 2.5, None]
    # A lapped car's seconds behind the leader at its last lap, served for Lapped rows only (gap_to_leader_s stays None for it).
    assert [r["lapped_gap_s"] for r in rows] == [None, None, 104.2]


def test_sprint_session_endpoints(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(
            select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)
        ).first()
        sq = SessionRow(weekend_id=wk.id, session_type="SQ", status="loaded")
        sprint = SessionRow(weekend_id=wk.id, session_type="SPRINT", status="loaded")
        db.add(sq)
        db.add(sprint)
        db.commit()
        db.refresh(sq)
        db.refresh(sprint)

        db.add(SectorBest(session_id=sq.id, driver="NOR", sector=1, best_time_s=29.0))
        db.add(StraightSegment(session_id=sq.id, driver="NOR", drs_zone_id=0, max_speed_kmh=330.0, trap_speed_kmh=328.0))
        db.add(SessionResult(session_id=sq.id, position=1, driver="NOR", constructor="McLaren", gap_to_leader=0.0, laps=None, status="Finished"))
        db.add(SessionResult(session_id=sprint.id, position=1, driver="VER", constructor="Red Bull", gap_to_leader=0.0, laps=19.0, status="Finished"))
        db.add(Stint(
            session_id=sprint.id, driver="VER", stint_number=1, compound="MEDIUM", lap_start=1, lap_end=19,
            avg_pace=90.0, lap_times_json=[90.0, 90.1, 90.2, 90.3, 90.4, 90.5], tyre_ages_json=[1, 2, 3, 4, 5, 6],
        ))
        db.commit()

    sprint_rows = client.get("/weekends/2025/11/results?session=SPRINT").json()
    assert sprint_rows[0]["driver"] == "VER"
    assert sprint_rows[0]["points"] == 8

    summary = client.get("/weekends/2025/11/session-summary?session=SQ").json()
    assert summary["session_type"] == "SQ"
    assert summary["order"][0]["driver"] == "NOR"
    assert summary["sectors"]["drivers"][0]["best_time_s"] == 29.0

    assert client.get("/weekends/2025/11/pace?session=SPRINT").json()["drivers"][0]["id"] == "VER"


def test_latest_insight_none_when_no_insights_exist(test_engine):
    from telogify.api.main import app as fresh_app

    def override():
        with Session(test_engine) as s:
            yield s

    fresh_app.dependency_overrides[get_session] = override
    try:
        client = TestClient(fresh_app)
        assert client.get("/insights/latest").json() is None
    finally:
        fresh_app.dependency_overrides.clear()


def test_next_race_uses_schedule_events_cache_wrapper(client, monkeypatch):
    from datetime import datetime, timedelta

    from telogify.analysis.schedule import Event
    from telogify.api import routes

    routes._schedule_events.cache_clear()
    now = datetime.utcnow()
    events = (Event(round=9, name="Silverstone", date=now + timedelta(days=10)),)
    monkeypatch.setattr(routes, "fetch_season_schedule", lambda year: events if year == now.year else ())
    body = client.get("/next-race").json()
    assert body["event_name"] == "Silverstone"
    routes._schedule_events.cache_clear()


def test_next_race_none_when_no_upcoming_events(client, monkeypatch):
    from telogify.api import routes

    monkeypatch.setattr(routes, "_schedule_events", lambda year: ())
    assert client.get("/next-race").json() is None


def test_schedule_events_self_heals_after_a_transient_empty_fetch(monkeypatch):
    """A single failed/empty fetch_season_schedule call must not poison the cache for the rest
    of the process -- an empty result expires after an hour, so a later call retries instead of
    permanently serving (). Both /season/{year}/weekends and the weekend_detail/sessions
    "coming soon" fallback depend on this to self-heal after a transient FastF1 outage."""
    from datetime import datetime

    from telogify.analysis.schedule import Event
    from telogify.api import routes

    routes._schedule_events.cache_clear()
    calls = {"n": 0}
    events = (Event(round=1, name="X", date=datetime.utcnow()),)

    def flaky(year):
        calls["n"] += 1
        return () if calls["n"] == 1 else events

    monkeypatch.setattr(routes, "fetch_season_schedule", flaky)
    clock = {"t": 0.0}
    monkeypatch.setattr(routes.time, "monotonic", lambda: clock["t"])
    assert routes._schedule_events(2030) == ()
    clock["t"] += routes._EMPTY_SCHEDULE_TTL_S  # an empty result is held briefly, no longer
    assert routes._schedule_events(2030) == events  # retried, not stuck on the empty result
    assert routes._schedule_events(2030) == events  # now cached for real
    assert calls["n"] == 2
    routes._schedule_events.cache_clear()


def test_empty_weekend_endpoints_return_placeholder_shapes(test_engine):
    """A weekend with no ingested sessions at all: every 'no data yet' branch in one pass."""
    with Session(test_engine) as db:
        wk = RaceWeekend(year=2024, round=1, circuit_name="X", country="Y", event_name="Empty GP")
        db.add(wk)
        db.commit()

    def override():
        with Session(test_engine) as s:
            yield s

    from telogify.api.main import app as fresh_app

    fresh_app.dependency_overrides[get_session] = override
    try:
        client = TestClient(fresh_app)
        assert client.get("/weekends/2024/1/pace").json()["drivers"] == []
        sectors = client.get("/weekends/2024/1/sectors").json()
        assert sectors == {"indicative": True, "session": None, "drivers": [], "dominance": []}
        topspeeds = client.get("/weekends/2024/1/topspeeds").json()
        assert topspeeds == {"indicative": True, "session": None, "drivers": []}
        ranking = client.get("/weekends/2024/1/practice-ranking").json()
        assert ranking == {"session": None, "form_from": None, "form_to": None, "rows": []}
        qc = client.get("/weekends/2024/1/quali-character").json()
        assert qc["session_type"] is None and qc["rows"] == []
        trace = client.get("/weekends/2024/1/quali-trace").json()
        assert trace == {
            "session_type": None, "grid_m": [], "corners": [], "drivers": [], "unavailable": [],
            "pole_driver": None, "pole_lap_time_s": None,
        }
        degradation = client.get("/weekends/2024/1/degradation").json()
        assert degradation == {"fits": [], "points": [], "reference_age_laps": None}
        assert client.get("/weekends/2024/1/results").json() == []
        assert client.get("/weekends/2024/1/race-start").json() == {"status": "absent", "summary": None, "not_listed": [], "rows": []}
        summary = client.get("/weekends/2024/1/session-summary?session=Q").json()
        assert summary["session_type"] is None and summary["order"] == []
    finally:
        fresh_app.dependency_overrides.clear()


def test_quali_trace_endpoint_serves_persisted_rows(test_engine):
    from telogify.models import QualiTrace

    with Session(test_engine) as db:
        wk = RaceWeekend(year=2023, round=1, circuit_name="X", country="Y", event_name="Trace GP")
        db.add(wk)
        db.commit()
        db.refresh(wk)
        quali = SessionRow(weekend_id=wk.id, session_type="Q", status="loaded")
        db.add(quali)
        db.commit()
        db.refresh(quali)
        db.add(QualiTrace(
            session_id=quali.id, driver="LEC", constructor="Ferrari", lap_time_s=80.0, is_pole=True,
            grid_m=[0.0, 100.0], corners_json=[{"number": 1, "distance_m": 50.0}],
            speed_kmh=[300.0, 310.0], throttle_pct=[100.0, 100.0], delta_s=[0.0, 0.0],
        ))
        db.commit()

    def override():
        with Session(test_engine) as s:
            yield s

    from telogify.api.main import app as fresh_app

    fresh_app.dependency_overrides[get_session] = override
    try:
        client = TestClient(fresh_app)
        out = client.get("/weekends/2023/1/quali-trace").json()
        assert out["session_type"] == "Q"
        assert out["drivers"][0]["driver"] == "LEC"
        assert out["drivers"][0]["is_pole"] is True
    finally:
        fresh_app.dependency_overrides.clear()


def _seed_quali_trace_weekend(test_engine, *, traces, results):
    """traces: list of (driver, constructor, lap_time_s, is_pole). results: list of
    (driver, position, q3_time_s). Returns nothing; use /weekends/2099/1/quali-trace."""
    from telogify.models import QualiTrace

    with Session(test_engine) as db:
        wk = RaceWeekend(year=2099, round=1, circuit_name="X", country="Y", event_name="Pole GP")
        db.add(wk)
        db.commit()
        db.refresh(wk)
        quali = SessionRow(weekend_id=wk.id, session_type="Q", status="loaded")
        db.add(quali)
        db.commit()
        db.refresh(quali)
        for drv, con, lt, is_pole in traces:
            db.add(QualiTrace(
                session_id=quali.id, driver=drv, constructor=con, lap_time_s=lt, is_pole=is_pole,
                grid_m=[0.0, 100.0], corners_json=[{"number": 1, "distance_m": 50.0}],
                speed_kmh=[300.0, 310.0], throttle_pct=[100.0, 100.0], delta_s=[0.0, 0.0],
            ))
        for drv, pos, q3 in results:
            db.add(SessionResult(session_id=quali.id, driver=drv, position=pos, q3_time_s=q3))
        db.commit()


def test_quali_trace_orders_by_official_classification_and_flags_official_pole(test_engine):
    # trace lap_time order (GAS fastest) matches official here; the point is is_pole comes from
    # SessionResult.position, and pole_driver/pole_lap_time_s are surfaced.
    _seed_quali_trace_weekend(
        test_engine,
        traces=[("RUS", "Mercedes", 81.846, False), ("GAS", "Alpine", 81.786, False), ("ANT", "Mercedes", 81.882, False)],
        results=[("GAS", 1, 81.786), ("RUS", 2, 81.846), ("ANT", 7, 81.882)],
    )

    def override():
        with Session(test_engine) as s:
            yield s

    from telogify.api.main import app as fresh_app

    fresh_app.dependency_overrides[get_session] = override
    try:
        out = TestClient(fresh_app).get("/weekends/2099/1/quali-trace").json()
        assert [d["driver"] for d in out["drivers"]] == ["GAS", "RUS", "ANT"]
        assert [d["is_pole"] for d in out["drivers"]] == [True, False, False]
        assert out["pole_driver"] == "GAS"
        assert out["pole_lap_time_s"] == 81.786
    finally:
        fresh_app.dependency_overrides.clear()


def test_quali_trace_flags_no_pole_when_official_pole_sitter_has_no_trace(test_engine):
    # 2026 R3 Japan shape: Antonelli took pole but his lap telemetry was scrubbed, so he has no
    # QualiTrace row. The chart must not call Russell pole -- no row is is_pole, but pole_driver
    # still names Antonelli so the frontend can relabel.
    _seed_quali_trace_weekend(
        test_engine,
        traces=[("RUS", "Mercedes", 89.076, True), ("PIA", "McLaren", 89.132, False)],
        results=[("ANT", 1, 88.778), ("RUS", 2, 89.076), ("PIA", 3, 89.132)],
    )

    def override():
        with Session(test_engine) as s:
            yield s

    from telogify.api.main import app as fresh_app

    fresh_app.dependency_overrides[get_session] = override
    try:
        out = TestClient(fresh_app).get("/weekends/2099/1/quali-trace").json()
        assert [d["driver"] for d in out["drivers"]] == ["RUS", "PIA"]
        assert not any(d["is_pole"] for d in out["drivers"])
        assert out["pole_driver"] == "ANT"
        assert out["pole_lap_time_s"] == 88.778
    finally:
        fresh_app.dependency_overrides.clear()


def test_quali_trace_reports_classified_drivers_without_a_trace(test_engine):
    # BOT set a time whose telemetry was unusable; PER set no time and is unclassified. Both are
    # untraced, but only BOT has a best_lap_s, so the chart can tell "no usable trace" from "no lap".
    _seed_quali_trace_weekend(
        test_engine,
        traces=[("RUS", "Mercedes", 89.076, True), ("PIA", "McLaren", 89.132, False)],
        results=[("RUS", 1, 89.076), ("PIA", 2, 89.132), ("BOT", 3, 89.5), ("PER", None, None)],
    )

    def override():
        with Session(test_engine) as s:
            yield s

    from telogify.api.main import app as fresh_app

    fresh_app.dependency_overrides[get_session] = override
    try:
        out = TestClient(fresh_app).get("/weekends/2099/1/quali-trace").json()
        assert [d["position"] for d in out["drivers"]] == [1, 2]
        assert [(u["driver"], u["position"], u["best_lap_s"]) for u in out["unavailable"]] == [
            ("BOT", 3, 89.5),
            ("PER", None, None),
        ]
    finally:
        fresh_app.dependency_overrides.clear()


def test_degradation_skips_unmapped_constructor_and_missing_tyre_age(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")).first()
        # a driver with no SessionResult row -> no constructor mapping -> excluded
        db.add(Stint(
            session_id=race.id, driver="UNKNOWN", stint_number=1, compound="SOFT", lap_start=1, lap_end=6,
            avg_pace=90.0, lap_times_json=[90.0] * 6, tyre_ages_json=[1, 2, 3, 4, 5, 6],
        ))
        # a stint with a None tyre age entry -> that lap dropped
        db.add(Stint(
            session_id=race.id, driver="NOR", stint_number=2, compound="HARD", lap_start=21, lap_end=22,
            avg_pace=89.0, lap_times_json=[89.0, 89.5], tyre_ages_json=[None, 1],
        ))
        db.commit()

    data = client.get("/weekends/2025/11/degradation").json()
    assert not any(p["constructor"] == "UNKNOWN" for p in data["points"])
    assert not any(p["tyre_age"] is None for p in data["points"])


def test_degradation_and_results_hide_stints_with_no_known_compound(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")).first()
        # NOR gets a mid-list stint FastF1 has no tyre data for (stored as the text "None")
        db.add(Stint(
            session_id=race.id, driver="NOR", stint_number=98, compound="None", lap_start=30, lap_end=35,
            avg_pace=90.0, lap_times_json=[90.0] * 6, tyre_ages_json=[1, 2, 3, 4, 5, 6],
        ))
        db.commit()

    deg = client.get("/weekends/2025/11/degradation").json()
    assert "None" not in {p["compound"] for p in deg["points"]}
    assert "None" not in {f["compound"] for f in deg["fits"]}
    nor = next(r for r in client.get("/weekends/2025/11/results").json() if r["driver"] == "NOR")
    assert "N" not in nor["strategy"].split("-")


def test_session_summary_winner_total_time_takes_priority(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")).first()
        winner = db.exec(select(SessionResult).where(SessionResult.session_id == race.id, SessionResult.position == 1)).first()
        winner.total_time_s = 5432.106
        db.add(winner)
        db.commit()

    summary = client.get("/weekends/2025/11/session-summary?session=R").json()
    assert summary["order"][0]["gap_label"] == "1:30:32.106"


def test_results_winner_total_time_takes_priority_over_gap_label(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")).first()
        winner = db.exec(select(SessionResult).where(SessionResult.session_id == race.id, SessionResult.position == 1)).first()
        winner.total_time_s = 5432.106
        db.add(winner)
        db.commit()

    rows = client.get("/weekends/2025/11/results").json()
    assert rows[0]["gap_label"] == "1:30:32.106"


def test_season_snapshot_404_for_unseen_year(client):
    assert client.get("/season/2019").status_code == 404


def test_season_snapshot_ok_for_seeded_year(client):
    out = client.get("/season/2025").json()
    assert out["year"] == 2025
    assert "constructors" in out


def test_season_weekends_unions_ingested_and_schedule(client, monkeypatch):
    from datetime import datetime

    from telogify.analysis.schedule import Event
    from telogify.api import routes

    events = (
        # Round 11 is already ingested by the fixture (as "Austrian Grand Prix") -- the DB row's
        # fields must win over whatever the schedule says for it.
        Event(round=11, name="Schedule Name Ignored", date=datetime(2025, 6, 29), country="X", location="Y"),
        Event(round=12, name="Future GP", date=datetime(2025, 8, 1), country="Neverland", location="Nowhere City"),
    )
    monkeypatch.setattr(routes, "_schedule_events", lambda year: events if year == 2025 else ())

    rows = client.get("/season/2025/weekends").json()
    by_round = {r["round"]: r for r in rows}
    assert set(by_round) == {11, 12}

    assert by_round[11]["ingested"] is True
    assert by_round[11]["id"] is not None
    assert by_round[11]["event_name"] == "Austrian Grand Prix"
    assert by_round[11]["date_utc"] == "2025-06-29T00:00:00Z"

    assert by_round[12]["ingested"] is False
    assert by_round[12]["id"] is None
    assert by_round[12]["event_name"] == "Future GP"
    assert by_round[12]["circuit_name"] == "Nowhere City"
    assert by_round[12]["date_utc"] == "2025-08-01T00:00:00Z"


def test_season_weekends_degrades_to_ingested_only_when_schedule_unavailable(client, monkeypatch):
    from telogify.api import routes

    monkeypatch.setattr(routes, "_schedule_events", lambda year: ())
    rows = client.get("/season/2025/weekends").json()
    assert len(rows) == 1
    assert rows[0]["round"] == 11
    assert rows[0]["ingested"] is True
    assert rows[0]["date_utc"] is None


def test_quali_trace_endpoint_session_exists_without_rows(client):
    # fixture's Q session has no QualiTrace rows -> the "session exists but no traces" branch
    out = client.get("/weekends/2025/11/quali-trace").json()
    assert out == {
        "session_type": "Q", "grid_m": [], "corners": [], "drivers": [], "unavailable": [],
        "pole_driver": None, "pole_lap_time_s": None,
    }


def test_season_stats_404_for_unseen_year(client):
    assert client.get("/season/2019/stats").status_code == 404


def test_season_stats_ok_for_seeded_year(client):
    out = client.get("/season/2025/stats").json()
    assert out is not None and "total_laps" in out


def test_traced_insights_serves_only_insights_with_an_unambiguous_source(client, test_engine):
    import json as _json

    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        trace = [{"tool": "get_constructor_ranking", "args": {}, "result": _json.dumps([{"constructor": "Ferrari", "race_pace_gap_s": 0.2501}])}]
        db.add(Insight(weekend_id=wk.id, slot=2, header="H2", explanation_web="Ferrari were 0.25 seconds behind.", explanation_email="E", source_tool_calls_json=trace))
        db.add(Insight(weekend_id=wk.id, slot=3, header="H3", explanation_web="Ferrari were 9.9 seconds behind.", explanation_email="E", source_tool_calls_json=trace))
        db.commit()
    resp = client.get("/insights/traced")
    assert resp.headers["cache-control"] == "public, max-age=3600"
    out = resp.json()
    assert [e["header"] for e in out] == ["H2"]  # slot 1's empty trace and slot 3's absent number are left out
    assert out[0]["row"] == {"constructor": "Ferrari", "race_pace_gap_s": 0.2501} and out[0]["traced"] == "0.25"
    assert out[0]["event_name"]


def test_season_deployment_shape_without_insights(client):
    out = client.get("/season/2025/deployment").json()
    assert "scatter" in out and "pu_groups" in out and "insights" in out
    assert out["insights"] == []
    assert out["ranking"] == []  # 2025: the PU supply map is 2026-only, so no ranking is claimed
    pu_names = {g["name"] for g in out["pu_groups"]}
    assert "Mercedes" in pu_names and "Ferrari" in pu_names


def test_season_deployment_serves_persisted_insights(client, test_engine):
    with Session(test_engine) as db:
        db.add(
            SeasonDeploymentInsight(
                year=2025, rank=1, pu_name="Ferrari", works_team="Ferrari",
                teams_json=["Ferrari", "Haas F1 Team"],
                header="Ferrari power holds acceleration best",
                explanation_web="Ferrari-powered cars kept accelerating hardest through the band.",
                source_metrics_json={"rank": 1, "pu": "Ferrari"},
            )
        )
        db.commit()
    out = client.get("/season/2025/deployment").json()
    assert len(out["insights"]) == 1
    row = out["insights"][0]
    assert row["slot"] == 1 and row["pu"] == "Ferrari" and row["works_team"] == "Ferrari"
    assert row["teams"] == ["Ferrari", "Haas F1 Team"]
    assert row["header"] == "Ferrari power holds acceleration best"


def test_chip_text_png_serves_valid_image(client):
    resp = client.get(
        "/chip/text.png",
        params={"text": "GEORGE RUSSELL", "font_size": 28, "text_color": "#27F4D2"},
    )
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "image/png"
    assert resp.content[:8] == b"\x89PNG\r\n\x1a\n"  # PNG magic bytes


def test_chip_text_png_with_background_serves_valid_image(client):
    resp = client.get(
        "/chip/text.png",
        params={
            "text": "Australian Grand Prix", "font_size": 15, "text_color": "#fff",
            "bg_color": "#E10600", "padding_top": 10, "padding_right": 18,
            "padding_bottom": 10, "padding_left": 18,
        },
    )
    assert resp.status_code == 200
    assert resp.content[:8] == b"\x89PNG\r\n\x1a\n"


def test_chip_text_png_rejects_invalid_color(client):
    resp = client.get(
        "/chip/text.png",
        params={"text": "x", "font_size": 12, "text_color": "not-a-color"},
    )
    assert resp.status_code == 422


def test_production_origins_are_always_allowed_for_cors():
    """Regression: deriving the CORS allowlist from WEB_BASE_URL alone took the live site down.

    Railway had no WEB_BASE_URL set, because digests are sent from a developer machine whose
    .env does have one, so the allowlist collapsed to localhost and the deployed frontend was
    refused by every request it made. The site must not depend on an env var nobody knew was
    load-bearing.
    """
    from telogify.config import PRODUCTION_ORIGINS, Settings

    for web_base_url in ("http://localhost:5173", "https://example.invalid", ""):
        origins = Settings(web_base_url=web_base_url).cors_origins
        for production_origin in PRODUCTION_ORIGINS:
            assert production_origin in origins, (web_base_url, origins)


def test_cors_origin_regex_scopes_preview_deployments():
    """Vercel mints a new hostname per deployment, so previews cannot be listed ahead of time.

    The regex must stay project-scoped: a bare `.*\\.vercel\\.app` would let any site hosted on
    Vercel call this API. Unset by default, so production matches no wildcard at all.
    """
    import re

    from telogify.config import Settings

    assert Settings().cors_origin_regex == "", "previews must be opt-in"

    pattern = re.compile(r"https://telogify-[a-z0-9-]+\.vercel\.app")
    assert pattern.fullmatch("https://telogify-git-pre-prod-tanish.vercel.app")
    assert pattern.fullmatch("https://telogify-abc123.vercel.app")
    assert not pattern.fullmatch("https://evil.vercel.app")
    assert not pattern.fullmatch("https://telogify-x.vercel.app.evil.dev")


def test_race_start_falls_back_to_0_100_and_carries_the_km_h_figure(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(
            select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")
        ).first()
        db.add(RaceStart(session_id=race.id, driver="NOR", constructor="McLaren", t_0_100_s=2.9, t_0_200_s=None, v_75m_kmh=151.0))
        db.add(RaceStart(session_id=race.id, driver="LEC", constructor="Ferrari", t_0_100_s=2.6, t_0_200_s=None, v_75m_kmh=None))
        db.commit()
    data = client.get("/weekends/2025/11/race-start").json()
    assert data["to_kmh"] == 100 and data["speed_distance_m"] == 75.0
    assert [r["driver"] for r in data["rows"]] == ["LEC", "NOR"]  # sorted by 0-100 on a 100 round
    assert data["rows"][0]["t_0_200_s"] is None and data["rows"][0]["t_100_200_s"] is None
    assert data["rows"][1]["v_75m_kmh"] == 151.0


def test_race_start_sends_the_power_unit_map_only_for_the_season_it_describes(client, test_engine):
    with Session(test_engine) as db:
        wk26 = RaceWeekend(year=2026, round=3, circuit_name="X", country="Y", event_name="Z GP")
        db.add(wk26)
        db.commit()
        db.refresh(wk26)
        race = SessionRow(weekend_id=wk26.id, session_type="R", status="loaded")
        db.add(race)
        db.commit()
        db.refresh(race)
        db.add(RaceStart(session_id=race.id, driver="HAM", constructor="Ferrari", t_0_100_s=2.5, t_0_200_s=4.6))
        db.add(RaceStart(session_id=race.id, driver="NOR", constructor="McLaren", t_0_100_s=2.6, t_0_200_s=4.7))
        db.commit()
        wid = wk26.id
    groups = client.get("/weekends/2026/3/race-start").json()["pu_groups"]
    by_name = {g["name"]: g for g in groups}
    assert "McLaren" in by_name["Mercedes"]["teams"] and by_name["Honda"]["works_team"] == "Aston Martin"
    # A team the map doesn't know -> no grouping at all, rather than silently dropping its cars.
    with Session(test_engine) as db:
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wid, SessionRow.session_type == "R")).first()
        db.add(RaceStart(session_id=race.id, driver="XXX", constructor="Brand New Team", t_0_100_s=2.9, t_0_200_s=5.0))
        db.commit()
    assert client.get("/weekends/2026/3/race-start").json()["pu_groups"] == []


def test_season_race_start_endpoint_shape_and_empty_season(client, test_engine):
    assert client.get("/season/2019/race-start").json() == {"rounds": [], "views": {}}  # no 404
    with Session(test_engine) as db:
        wk = RaceWeekend(year=2026, round=7, circuit_name="X", country="Y", event_name="Test GP")
        db.add(wk)
        db.commit()
        db.refresh(wk)
        race = SessionRow(weekend_id=wk.id, session_type="R", status="loaded")
        db.add(race)
        db.commit()
        db.refresh(race)
        db.add(RaceStart(session_id=race.id, driver="HAM", constructor="Ferrari", t_0_100_s=2.4, t_0_200_s=4.5))
        db.add(RaceStart(session_id=race.id, driver="NOR", constructor="McLaren", t_0_100_s=2.5, t_0_200_s=4.7))
        db.commit()
    data = client.get("/season/2026/race-start").json()
    assert [r["round"] for r in data["rounds"]] == [7]
    row = data["views"]["teams"]["rows"][0]
    assert row["key"] == "Ferrari" and row["points"][0]["metric"] == 200
    assert {"weighted_gap_pct", "flat_gap_pct", "rank_weighted", "form_places", "n_rounds", "color_team"} <= set(row)
    assert "pu" in data["views"]


def test_race_start_sort_survives_a_row_without_a_0_200_time_on_a_200_round(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")).first()
        db.add(RaceStart(session_id=race.id, driver="AAA", constructor="Ferrari", t_0_100_s=2.5, t_0_200_s=4.6))
        db.add(RaceStart(session_id=race.id, driver="BBB", constructor="McLaren", t_0_100_s=2.4, t_0_200_s=None))
        db.commit()
    resp = client.get("/weekends/2025/11/race-start")
    assert resp.status_code == 200  # used to be a TypeError comparing None with a float
    assert {r["driver"] for r in resp.json()["rows"]} == {"AAA", "BBB"}


def _race_with_roster(test_engine, year, rnd, roster):
    with Session(test_engine) as db:
        wk = RaceWeekend(year=year, round=rnd, circuit_name="X", country="Y", event_name="Test GP")
        db.add(wk)
        db.commit()
        db.refresh(wk)
        race = SessionRow(weekend_id=wk.id, session_type="R", status="loaded")
        db.add(race)
        db.commit()
        db.refresh(race)
        for i, (driver, team, status) in enumerate(roster, start=1):
            db.add(SessionResult(session_id=race.id, position=i, driver=driver, constructor=team, gap_to_leader=None, laps=50.0, status=status))
        db.commit()
        return race.id


def test_race_start_names_who_is_not_listed_and_why(client, test_engine):
    rid = _race_with_roster(test_engine, 2026, 8, [
        ("HAM", "Ferrari", "Finished"), ("NOR", "McLaren", "Finished"), ("HAD", "Red Bull Racing", "Finished"),
        ("PIA", "McLaren", "Did not start"), ("OLD", "Haas F1 Team", "Finished"),
    ])
    with Session(test_engine) as db:
        db.add(RaceStart(session_id=rid, driver="HAM", constructor="Ferrari", t_0_100_s=2.4, t_0_200_s=4.5))
        db.add(RaceStart(session_id=rid, driver="NOR", constructor="McLaren", t_0_100_s=2.5, t_0_200_s=4.6))
        db.add(RaceStartSkip(session_id=rid, driver="HAD", constructor="Red Bull Racing", reason="late_launch"))
        db.add(RaceStartSkip(session_id=rid, driver="PIA", constructor="McLaren", reason="did_not_start"))
        db.commit()
    data = client.get("/weekends/2026/8/race-start").json()
    assert data["status"] == "ok" and data["summary"] is None
    nl = [(n["driver"], n["reason"]) for n in data["not_listed"]]
    # Fixed reason order (did not start first), and OLD, with no reason recorded, is never hidden.
    assert nl == [("PIA", "did_not_start"), ("HAD", "late_launch"), ("OLD", "no_reading")]
    assert data["not_listed"][1]["label"].startswith("Left the grid more than 3 s after the field")
    assert data["not_listed"][2]["label"] == "No start reading recorded"


def test_race_start_with_no_shared_start_is_a_none_card_with_a_plain_summary(client, test_engine):
    rid = _race_with_roster(test_engine, 2026, 9, [("HAM", "Ferrari", "Finished"), ("NOR", "McLaren", "Finished")])
    with Session(test_engine) as db:
        for d, team in (("HAM", "Ferrari"), ("NOR", "McLaren")):
            db.add(RaceStartSkip(session_id=rid, driver=d, constructor=team, reason="no_common_start"))
        db.commit()
    data = client.get("/weekends/2026/9/race-start").json()
    assert data["status"] == "none" and data["rows"] == []
    assert data["summary"].startswith("Too few cars showed a clean launch from a standstill")
    assert {n["reason"] for n in data["not_listed"]} == {"no_common_start"}


def test_race_start_with_nothing_recorded_never_claims_a_cause(client, test_engine):
    _race_with_roster(test_engine, 2026, 10, [("HAM", "Ferrari", "Finished")])
    data = client.get("/weekends/2026/10/race-start").json()
    assert data["status"] == "none"
    assert data["summary"] == "Start data could not be read for this race."
    assert data["not_listed"] == [{"driver": "HAM", "constructor": "Ferrari", "reason": "no_reading", "label": "No start reading recorded"}]


def test_results_serves_status_laps_down_grid_places_gained_and_stints(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        quali = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "Q")).first()
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")).first()
        # classified start: LEC P1, NOR P3, ALO P2; RET started P4 and retired; NOQ set no time (no position)
        for drv, pos in (("LEC", 1), ("ALO", 2), ("NOR", 3), ("RET", 4), ("NOQ", None)):
            db.add(SessionResult(session_id=quali.id, driver=drv, constructor="X", position=pos))
        db.add(SessionResult(session_id=race.id, position=4, driver="RET", constructor="X", laps=10.0, status="Retired"))
        db.add(SessionResult(session_id=race.id, position=5, driver="NOQ", constructor="X", laps=71.0, status="Finished"))
        db.add(Stint(session_id=race.id, driver="NOR", stint_number=2, compound="None", lap_start=21, lap_end=71,
                     avg_pace=90.0, lap_times_json=[90.0], tyre_ages_json=[1]))
        db.commit()

    rows = {r["driver"]: r for r in client.get("/weekends/2025/11/results").json()}
    assert rows["NOR"]["grid"] == 3 and rows["NOR"]["places_gained"] == 2  # P3 -> P1
    assert rows["LEC"]["places_gained"] == -1  # P1 -> P2
    assert rows["ALO"]["status"] == "Lapped" and rows["ALO"]["laps_down"] == 3
    assert rows["RET"]["status"] == "Retired" and rows["RET"]["places_gained"] is None  # a DNF is not "lost 0"
    assert rows["RET"]["laps_down"] is None and rows["NOR"]["laps_down"] is None  # only a Lapped finisher is laps down
    assert rows["NOQ"]["grid"] is None and rows["NOQ"]["places_gained"] is None
    assert rows["NOR"]["stints"] == [
        {"compound": "MEDIUM", "lap_start": 1, "lap_end": 20},
        {"compound": None, "lap_start": 21, "lap_end": 71},  # unknown tyre: still a stint, no compound
    ]
    assert rows["LEC"]["stints"][0]["compound"] == "MEDIUM"


def test_results_on_a_degraded_round_has_no_status_and_no_places_gained(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        quali = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "Q")).first()
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")).first()
        db.add(SessionResult(session_id=quali.id, driver="NOR", constructor="McLaren", position=2))
        for r in db.exec(select(SessionResult).where(SessionResult.session_id == race.id)).all():
            r.status = ""  # FastF1's position-only fallback
            r.laps = None
            db.add(r)
        db.commit()

    rows = client.get("/weekends/2025/11/results").json()
    assert all(r["status"] is None and r["places_gained"] is None and r["laps_down"] is None for r in rows)


def test_quali_results_serves_segments_with_cut_and_hides_when_no_times(client, test_engine):
    assert client.get("/weekends/2025/11/quali-results").json() == {"session_type": "Q", "segments": []}  # no q times yet
    assert client.get("/weekends/2025/11/quali-results?session=SQ").json() == {"session_type": None, "segments": []}

    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        quali = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "Q")).first()
        db.add(SessionResult(session_id=quali.id, driver="NOR", constructor="McLaren", position=1, q1_time_s=80.1, q2_time_s=79.5, q3_time_s=78.9))
        db.add(SessionResult(session_id=quali.id, driver="LEC", constructor="Ferrari", position=2, q1_time_s=80.3, q2_time_s=79.6, q3_time_s=79.0))
        db.commit()

    out = client.get("/weekends/2025/11/quali-results").json()
    assert [s["name"] for s in out["segments"]] == ["Q3", "Q2", "Q1"]
    q3 = out["segments"][0]
    assert [r["driver"] for r in q3["rows"]] == ["NOR", "LEC"]
    assert q3["rows"][1]["gap_to_fastest_s"] == 0.1 and q3["cut_s"] is None


def _set_grids(test_engine, grids):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")).first()
        quali = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "Q")).first()
        # Qualifying says NOR P1, LEC P2, ALO P3: the OFFICIAL grid below deliberately disagrees (a penalty / a no-time car).
        for drv, pos in (("NOR", 1), ("LEC", 2), ("ALO", 3)):
            db.add(SessionResult(session_id=quali.id, driver=drv, constructor="X", position=pos))
        for r in db.exec(select(SessionResult).where(SessionResult.session_id == race.id)).all():
            r.grid = grids.get(r.driver)
            db.add(r)
        db.commit()


def test_results_prefers_the_official_grid_when_every_starter_has_one(client, test_engine):
    _set_grids(test_engine, {"NOR": 5, "LEC": 2, "ALO": 22})  # ALO: no quali time, started last
    rows = {r["driver"]: r for r in client.get("/weekends/2025/11/results").json()}
    assert {d: r["grid_source"] for d, r in rows.items()} == {"NOR": "official", "LEC": "official", "ALO": "official"}
    assert rows["NOR"]["grid"] == 5 and rows["NOR"]["places_gained"] == 4  # not the qualifying P1 -> 0
    assert rows["LEC"]["places_gained"] == 0
    assert rows["ALO"]["grid"] == 22 and rows["ALO"]["places_gained"] == 19  # lapped finisher still counts


def test_results_falls_back_for_the_whole_race_when_one_starter_lacks_a_grid(client, test_engine):
    _set_grids(test_engine, {"NOR": 5, "LEC": 2})  # ALO has none: mixing sources would compare unlike slots
    rows = {r["driver"]: r for r in client.get("/weekends/2025/11/results").json()}
    assert {r["grid_source"] for r in rows.values()} == {"qualifying"}
    assert rows["NOR"]["grid"] == 1 and rows["LEC"]["grid"] == 2  # qualifying positions, not 5 and 2


def test_results_a_did_not_start_car_without_a_grid_does_not_force_the_fallback(client, test_engine):
    _set_grids(test_engine, {"NOR": 5, "LEC": 2, "ALO": 3})
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")).first()
        db.add(SessionResult(session_id=race.id, position=4, driver="DNS", constructor="X", status="Did not start"))
        db.commit()
    rows = client.get("/weekends/2025/11/results").json()
    assert {r["grid_source"] for r in rows} == {"official"}


def test_results_a_withdrawn_car_with_no_grid_and_no_laps_does_not_force_the_fallback(client, test_engine):
    # Real feeds (2023 Italian GP: Stroll "Withdrew"; 2021 Abu Dhabi: Mazepin "Illness"): no grid slot, 0 laps, a non-"did not
    # start" word. One such car must not throw away every other car's official grid (and so every grid penalty).
    _set_grids(test_engine, {"NOR": 5, "LEC": 2, "ALO": 3})
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")).first()
        db.add(SessionResult(session_id=race.id, position=None, driver="WDR", constructor="X", status="Withdrew", laps=0.0))
        db.commit()
    rows = {r["driver"]: r for r in client.get("/weekends/2025/11/results").json()}
    assert {r["grid_source"] for r in rows.values()} == {"official"}
    assert rows["NOR"]["grid"] == 5 and rows["NOR"]["places_gained"] == 4
    assert rows["WDR"]["grid"] is None and rows["WDR"]["places_gained"] is None


def test_results_a_car_that_ran_but_has_no_grid_still_forces_the_fallback(client, test_engine):
    # the other side of the same rule: laps > 0 and no slot is MISSING DATA, not a non-starter
    _set_grids(test_engine, {"NOR": 5, "LEC": 2, "ALO": 3})
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025, RaceWeekend.round == 11)).first()
        race = db.exec(select(SessionRow).where(SessionRow.weekend_id == wk.id, SessionRow.session_type == "R")).first()
        db.add(SessionResult(session_id=race.id, position=4, driver="RAN", constructor="X", status="Finished", laps=71.0))
        db.commit()
    assert {r["grid_source"] for r in client.get("/weekends/2025/11/results").json()} == {"qualifying"}


def test_results_a_pit_lane_start_says_so_and_is_not_a_grid_slot(client, test_engine):
    _set_grids(test_engine, {"NOR": 5, "LEC": 0, "ALO": 3})  # LEC started from the pit lane (official grid 0)
    rows = {r["driver"]: r for r in client.get("/weekends/2025/11/results").json()}
    assert rows["LEC"]["pit_lane"] is True
    assert rows["LEC"]["grid"] is None and rows["LEC"]["places_gained"] is None  # not "P0", not a gain against a slot
    assert rows["NOR"]["pit_lane"] is False and rows["NOR"]["grid"] == 5
    assert {r["grid_source"] for r in rows.values()} == {"official"}  # a pit-lane start is a start: no fallback


def test_results_a_non_starter_with_grid_zero_is_not_a_pit_lane_start(client, test_engine):
    _set_grids(test_engine, {"NOR": 5, "LEC": 0, "ALO": 3})
    with Session(test_engine) as db:
        lec = db.exec(select(SessionResult).where(SessionResult.driver == "LEC")).all()
        for r in lec:
            r.status = "Did not start"
        db.commit()
    rows = {r["driver"]: r for r in client.get("/weekends/2025/11/results").json()}
    assert rows["LEC"]["pit_lane"] is False  # a DNS never started from anywhere


def test_results_an_all_zero_grid_is_unknown_not_everyone_in_the_pit_lane(client, test_engine):
    _set_grids(test_engine, {"NOR": 0, "LEC": 0, "ALO": 0})
    rows = {r["driver"]: r for r in client.get("/weekends/2025/11/results").json()}
    assert {r["grid_source"] for r in rows.values()} == {"qualifying"}
    assert not any(r["pit_lane"] for r in rows.values())


def test_schedule_events_keeps_an_empty_result_briefly_only(monkeypatch):
    from telogify.api import routes

    routes._schedule_events.cache_clear()
    calls, clock = {"n": 0}, {"t": 1000.0}
    monkeypatch.setattr(routes.time, "monotonic", lambda: clock["t"])

    def empty(year):
        calls["n"] += 1
        return ()

    monkeypatch.setattr(routes, "fetch_season_schedule", empty)
    routes._schedule_events(2031)
    clock["t"] += routes._EMPTY_SCHEDULE_TTL_S - 1
    routes._schedule_events(2031)
    assert calls["n"] == 1  # served from cache: the off-season home page stops refetching
    clock["t"] += 2
    routes._schedule_events(2031)
    assert calls["n"] == 2  # expired: a newly published calendar is picked up
    routes._schedule_events.cache_clear()


def test_season_wrap_endpoint(client, monkeypatch):
    from datetime import datetime

    from telogify.analysis.schedule import Event
    from telogify.api import routes

    assert client.get("/season/2019/wrap").status_code == 404
    monkeypatch.setattr(routes, "_schedule_events", lambda year: (Event(round=11, name="X", date=datetime(2025, 6, 29)),))
    out = client.get("/season/2025/wrap").json()
    assert out["year"] == 2025 and out["sessions"] == 3
    assert out["progress"] == {"rounds_done": 1, "rounds_total": 1, "complete": True}


def test_season_insights_endpoint_serves_every_race_insight_in_order(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025)).first()
        db.add(Insight(weekend_id=wk.id, slot=2, header="Second", explanation_web="No.", explanation_email="E"))
        db.commit()
    out = client.get("/season/2025/insights").json()
    assert [(r["round"], r["slot"]) for r in out] == [(11, 1), (11, 2)]
    assert out[1] == {"year": 2025, "round": 11, "event_name": out[0]["event_name"], "slot": 2, "header": "Second", "explanation_web": "No."}
    assert client.get("/season/2019/insights").json() == []


def test_season_podiums_endpoint_serves_the_main_race_top_three(client, test_engine):
    with Session(test_engine) as db:
        wk = db.exec(select(RaceWeekend).where(RaceWeekend.year == 2025)).first()
        sprint = SessionRow(weekend_id=wk.id, session_type="SPRINT", status="loaded")
        db.add(sprint)
        db.commit()
        db.add(SessionResult(session_id=sprint.id, position=1, driver="VER", constructor="Red Bull Racing", status="Finished"))
        db.commit()
    out = client.get("/season/2025/podiums").json()
    assert [r["round"] for r in out] == [11]
    assert [(p["position"], p["driver"]) for p in out[0]["podium"]] == [(1, "NOR"), (2, "LEC"), (3, "ALO")]  # sprint ignored
    assert client.get("/season/2019/podiums").json() == []


def test_season_export_csv(client):
    import csv as _csv
    import io as _io

    from telogify.analysis.season_export import COLUMNS

    assert client.get("/season/2019/export.csv").status_code == 404
    resp = client.get("/season/2025/export.csv")
    assert resp.headers["content-type"].startswith("text/csv")
    assert 'filename="telogify-2025-season.csv"' in resp.headers["content-disposition"]
    rows = list(_csv.DictReader(_io.StringIO(resp.text)))
    assert list(rows[0]) == COLUMNS if rows else resp.text.strip() == ",".join(COLUMNS)


def test_schedule_events_refreshes_a_good_schedule_and_keeps_it_through_a_failed_refresh(monkeypatch):
    from datetime import datetime

    from telogify.analysis.schedule import Event
    from telogify.api import routes

    routes._schedule_events.cache_clear()
    clock = {"t": 0.0}
    monkeypatch.setattr(routes.time, "monotonic", lambda: clock["t"])
    v1 = (Event(round=1, name="A", date=datetime(2030, 3, 1)), Event(round=2, name="B", date=datetime(2030, 4, 1)))
    v2 = v1[:1]  # round 2 cancelled after the first fetch
    replies = iter([v1, (), v2])
    monkeypatch.setattr(routes, "fetch_season_schedule", lambda year: next(replies))
    assert routes._schedule_events(2030) == v1
    clock["t"] += routes._SCHEDULE_TTL_S
    assert routes._schedule_events(2030) == v1  # the refresh failed: the last good schedule stays
    clock["t"] += routes._SCHEDULE_TTL_S
    assert routes._schedule_events(2030) == v2  # the cancellation is picked up, no restart needed
    routes._schedule_events.cache_clear()
