from telogify.analysis.season_export import COLUMNS, season_export_rows

SNAPSHOT = {
    "year": 2025,
    "rounds": [{"round": 1, "event_name": "A GP"}, {"round": 2, "event_name": "B GP"}],
    "constructors": [
        {
            "constructor": "McLaren", "overall_rank": 1, "overall_gap_s": 0.0,
            "trend": {"pace": [{"round": 1, "value": 0.0}, {"round": 2, "value": 0.12345}], "quali": [{"round": 1, "value": 0.1}]},
            "form": {"cumulative": {"form_places": 2}},
        },
        {
            "constructor": "Haas", "overall_rank": 2, "overall_gap_s": 0.8,
            "trend": {"pace": [{"round": 2, "value": 0.9}], "quali": []},
            "form": {"cumulative": None},
        },
    ],
}
START = {"views": {"teams": {"rows": [{"key": "Haas", "points": [{"round": 1, "metric": 100, "gap_pct": 4.56789}]}]}}}
PU_GROUPS = [{"name": "Mercedes", "teams": ["McLaren"]}, {"name": "Ferrari", "teams": ["Haas"]}]


def test_rows_follow_the_page_order_and_keep_only_rounds_with_a_figure():
    rows = season_export_rows(SNAPSHOT, START, [{"pu": "Mercedes", "rank": 1}, {"pu": "Ferrari", "rank": 2}], PU_GROUPS)
    assert [(r["team"], r["round"]) for r in rows] == [("McLaren", 1), ("McLaren", 2), ("Haas", 1), ("Haas", 2)]
    assert all(set(r) == set(COLUMNS) for r in rows)
    mcl2, haas1 = rows[1], rows[2]
    assert mcl2["race_pace_gap_s"] == 0.123 and mcl2["qualifying_gap_pct"] is None
    assert mcl2["season_form_places"] == 2 and mcl2["power_unit"] == "Mercedes" and mcl2["power_unit_rank"] == 1
    # Haas round 1 exists only through its race start, on the 0-100 measure.
    assert haas1["race_pace_gap_s"] is None and haas1["race_start_gap_pct"] == 4.568
    assert haas1["race_start_measure"] == "0-100 km/h" and haas1["season_form_places"] is None


def test_power_unit_columns_stay_empty_when_the_map_does_not_apply():
    rows = season_export_rows(SNAPSHOT, {"views": {}}, [], PU_GROUPS)
    assert all(r["power_unit"] is None and r["power_unit_rank"] is None for r in rows)
