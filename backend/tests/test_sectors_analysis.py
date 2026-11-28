from telogify.analysis.sectors import (
    best_across_sessions,
    best_top_speeds,
    sector_dominance,
    team_practice_ranking,
)


def test_best_across_sessions_keeps_minimum_and_its_session():
    rows = [
        {"driver": "VER", "sector": 1, "best_time_s": 30.5, "session_type": "FP1"},
        {"driver": "VER", "sector": 1, "best_time_s": 29.9, "session_type": "FP2"},
        {"driver": "VER", "sector": 1, "best_time_s": 30.1, "session_type": "FP3"},
    ]
    out = best_across_sessions(rows)
    assert len(out) == 1
    assert out[0].best_time_s == 29.9
    assert out[0].session_type == "FP2"


def test_best_across_sessions_separates_sectors():
    rows = [
        {"driver": "VER", "sector": 1, "best_time_s": 30.0, "session_type": "FP1"},
        {"driver": "VER", "sector": 2, "best_time_s": 40.0, "session_type": "FP1"},
    ]
    out = {b.sector: b.best_time_s for b in best_across_sessions(rows)}
    assert out == {1: 30.0, 2: 40.0}


def test_sector_dominance_ranks_by_constructor_best_with_margin():
    rows = [
        {"sector": 1, "best_time_s": 30.0, "constructor": "Ferrari"},
        {"sector": 1, "best_time_s": 30.5, "constructor": "Mercedes"},
        {"sector": 1, "best_time_s": 29.9, "constructor": "Ferrari"},  # teammate, still Ferrari's best
    ]
    out = sector_dominance(rows)
    assert len(out) == 1
    assert out[0].constructor == "Ferrari"
    assert out[0].best_time_s == 29.9
    assert abs(out[0].margin_s - 0.6) < 1e-9


def test_sector_dominance_no_margin_with_single_constructor():
    rows = [{"sector": 1, "best_time_s": 30.0, "constructor": "Ferrari"}]
    out = sector_dominance(rows)
    assert out[0].margin_s is None


def test_sector_dominance_ignores_rows_without_constructor():
    rows = [{"sector": 1, "best_time_s": 30.0, "constructor": None}]
    assert sector_dominance(rows) == []


def test_best_top_speeds_picks_max_across_zones_and_sessions():
    rows = [
        {"driver": "VER", "session_type": "FP1", "max_speed_kmh": 320.0},
        {"driver": "VER", "session_type": "FP2", "max_speed_kmh": 325.0},
        {"driver": "VER", "session_type": "FP1", "max_speed_kmh": 310.0},
    ]
    out = {b["driver"]: b for b in best_top_speeds(rows)}
    assert out["VER"]["max_speed_kmh"] == 325.0
    assert out["VER"]["session_type"] == "FP2"


def _sec(team, sector, t):
    return {"constructor": team, "sector": sector, "best_time_s": t}


def test_team_practice_ranking_takes_each_sector_from_the_faster_car():
    rows = [_sec("A", 1, 30.0), _sec("A", 1, 29.0), _sec("A", 2, 40.0), _sec("A", 2, 41.0), _sec("A", 3, 20.0),
            _sec("B", 1, 29.5), _sec("B", 2, 39.0), _sec("B", 3, 20.0)]
    speeds = [{"constructor": "A", "max_speed_kmh": 320.0}, {"constructor": "A", "max_speed_kmh": 331.0}]
    b, a = team_practice_ranking(rows, speeds)
    assert (b["constructor"], b["rank"], b["gap_s"]) == ("B", 1, 0)
    assert a["theoretical_lap_s"] == 89.0
    assert a["gap_s"] == 0.5
    assert a["sector_gap_s"] == {1: 0.0, 2: 1.0, 3: 0.0}
    assert a["top_speed_kmh"] == 331.0
    assert b["top_speed_kmh"] is None


def test_team_practice_ranking_missing_sector_is_unranked_and_last():
    rows = [_sec("A", 1, 1.0), _sec("A", 2, 1.0),  # would "win" if summed without S3
            _sec("B", 1, 30.0), _sec("B", 2, 40.0), _sec("B", 3, 20.0), _sec(None, 1, 0.1)]
    out = team_practice_ranking(rows, [])
    assert [r["constructor"] for r in out] == ["B", "A"]
    assert out[1]["rank"] is None and out[1]["gap_s"] is None and out[1]["theoretical_lap_s"] is None
    assert out[1]["sector_gap_s"][3] is None
    assert team_practice_ranking([], []) == []
