from telogify.analysis.season_stats import build_season_stats
from telogify.models import RaceWeekend, Session as SessionRow, Stint


def test_build_season_stats_returns_none_when_year_has_no_weekends(db_session):
    assert build_season_stats(2025, db_session) is None


def test_build_season_stats_sums_laps_and_km_for_known_circuit(db_session):
    wk = RaceWeekend(year=2025, round=8, circuit_name="Monte Carlo", country="Monaco", event_name="Monaco GP")
    db_session.add(wk)
    db_session.commit()
    db_session.refresh(wk)

    race = SessionRow(weekend_id=wk.id, session_type="R", status="loaded")
    db_session.add(race)
    db_session.commit()
    db_session.refresh(race)

    db_session.add_all(
        [
            Stint(session_id=race.id, driver="LEC", stint_number=1, lap_times_json=[90.1, 90.2, 90.3]),
            Stint(session_id=race.id, driver="LEC", stint_number=2, lap_times_json=[90.4, 90.5]),
        ]
    )
    db_session.commit()

    out = build_season_stats(2025, db_session)

    # Monte Carlo is 3.337 km; 5 laps total across the two stints.
    assert out == {"year": 2025, "total_laps": 5, "total_km": round(5 * 3.337, 1)}


def test_build_season_stats_counts_laps_but_not_km_for_unknown_circuit(db_session):
    wk = RaceWeekend(year=2025, round=99, circuit_name="Nowhere Speedway", country="Nowhere", event_name="Nowhere GP")
    db_session.add(wk)
    db_session.commit()
    db_session.refresh(wk)

    race = SessionRow(weekend_id=wk.id, session_type="R", status="loaded")
    db_session.add(race)
    db_session.commit()
    db_session.refresh(race)

    db_session.add(Stint(session_id=race.id, driver="HAM", stint_number=1, lap_times_json=[91.0, 91.1]))
    db_session.commit()

    out = build_season_stats(2025, db_session)

    assert out == {"year": 2025, "total_laps": 2, "total_km": 0.0}


def test_build_season_stats_sums_across_multiple_weekends_same_year(db_session):
    wk1 = RaceWeekend(year=2025, round=1, circuit_name="Melbourne", country="Australia", event_name="Australian GP")
    wk2 = RaceWeekend(year=2025, round=2, circuit_name="Shanghai", country="China", event_name="Chinese GP")
    db_session.add_all([wk1, wk2])
    db_session.commit()
    db_session.refresh(wk1)
    db_session.refresh(wk2)

    race1 = SessionRow(weekend_id=wk1.id, session_type="R", status="loaded")
    race2 = SessionRow(weekend_id=wk2.id, session_type="R", status="loaded")
    db_session.add_all([race1, race2])
    db_session.commit()
    db_session.refresh(race1)
    db_session.refresh(race2)

    db_session.add(Stint(session_id=race1.id, driver="VER", stint_number=1, lap_times_json=[80.0, 80.1]))
    db_session.add(Stint(session_id=race2.id, driver="VER", stint_number=1, lap_times_json=[95.0]))
    db_session.commit()

    out = build_season_stats(2025, db_session)

    expected_km = round(2 * 5.278 + 1 * 5.451, 1)
    assert out == {"year": 2025, "total_laps": 3, "total_km": expected_km}


def test_build_season_wrap_counts_stored_rows_for_that_year_only(db_session):
    from telogify.analysis.season_stats import build_season_wrap
    from telogify.models import Fingerprint, Insight, QualiInsight, RaceRestart, RaceStart

    assert build_season_wrap(2025, db_session) is None
    ids = {}
    for year in (2025, 2024):
        wk = RaceWeekend(year=year, round=1, circuit_name="Yas Marina", country="UAE", event_name="Abu Dhabi GP")
        db_session.add(wk)
        db_session.commit()
        race, quali = SessionRow(weekend_id=wk.id, session_type="R"), SessionRow(weekend_id=wk.id, session_type="Q")
        db_session.add_all([race, quali])
        db_session.commit()
        db_session.add_all([
            Stint(session_id=race.id, driver="VER", stint_number=1, lap_times_json=[90.0, 90.1]),
            Fingerprint(session_id=race.id, driver="VER", corner_number=1, clean_lap_count=2),
            Fingerprint(session_id=quali.id, driver="VER", corner_number=2, clean_lap_count=3),
            RaceStart(session_id=race.id, driver="VER", t_0_100_s=2.9),
            RaceStart(session_id=race.id, driver="NOR", t_0_100_s=3.0),
            RaceRestart(session_id=race.id, start_index=1, driver="VER", t_0_100_s=2.8),
            Insight(weekend_id=wk.id, slot=1, header="h", explanation_web="w", explanation_email="e"),
            QualiInsight(weekend_id=wk.id, slot=1, header="h", explanation_web="w", explanation_email="e"),
        ])
        db_session.commit()

    assert build_season_wrap(2025, db_session) == {
        "year": 2025, "total_laps": 2, "total_km": round(2 * 5.281, 1),  # Yas Marina has a length now
        "corner_passes": 5, "sessions": 2, "car_launches": 3, "insights": 2,
    }


def test_build_season_wrap_leaves_km_out_when_a_circuit_has_no_length(db_session):
    from telogify.analysis.season_stats import build_season_wrap

    db_session.add_all([
        RaceWeekend(year=2025, round=1, circuit_name="Melbourne", country="AU", event_name="AUS"),
        RaceWeekend(year=2025, round=2, circuit_name="Nowhere Street", country="X", event_name="New GP"),
    ])
    db_session.commit()
    out = build_season_wrap(2025, db_session)
    assert out["total_km"] is None and out["sessions"] == 0


def _events(*rounds):
    from datetime import datetime

    from telogify.analysis.schedule import Event

    return tuple(Event(round=r, name=f"R{r}", date=datetime(2025, 1, 1 + r)) for r in rounds)


def test_is_final_round_needs_a_schedule_and_no_later_round():
    from telogify.analysis.schedule import is_final_round

    assert is_final_round(3, _events(0, 1, 2, 3))  # round 0 = pre-season testing, ignored
    assert not is_final_round(2, _events(1, 2, 3))
    assert not is_final_round(3, ())  # a failed fetch never ends a season


def test_season_progress_counts_races_and_ends_only_on_the_final_race(db_session):
    from telogify.analysis.season_stats import season_progress

    for rnd, types in ((1, ["Q", "R"]), (2, ["Q", "R"]), (3, ["FP1"])):  # round 3: practice only
        wk = RaceWeekend(year=2025, round=rnd, circuit_name="X", country="X", event_name=f"R{rnd}")
        db_session.add(wk)
        db_session.commit()
        db_session.add_all([SessionRow(weekend_id=wk.id, session_type=t) for t in types])
    db_session.commit()

    assert season_progress(2025, db_session, _events(1, 2, 3)) == {"rounds_done": 2, "rounds_total": 3, "complete": False}
    # Round 3's weekend row exists, but the season is not over until its RACE is in.
    assert season_progress(2025, db_session, _events(1, 2)) == {"rounds_done": 2, "rounds_total": 2, "complete": True}
    assert season_progress(2025, db_session, ()) == {"rounds_done": 2, "rounds_total": None, "complete": False}
    assert season_progress(2031, db_session, _events(1)) == {"rounds_done": 0, "rounds_total": 1, "complete": False}
