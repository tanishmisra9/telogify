"""The Trends page's season data as flat CSV rows: one row per team per round. Pure: it reshapes
the payloads the season endpoints already serve (build_season_snapshot, build_season_start,
season_deployment.build_ranking), so a downloaded figure can never disagree with the page."""

COLUMNS = [
    "year", "round", "event", "team",
    "race_pace_gap_s", "qualifying_gap_pct", "race_start_gap_pct", "race_start_measure",
    "season_pace_rank", "season_pace_gap_s", "season_form_places", "power_unit", "power_unit_rank",
]

_MEASURE = {200: "0-200 km/h", 100: "0-100 km/h"}


def _r(v: float | None) -> float | None:
    # Three decimals: the precision the page prints (+0.179s), not the float's full tail.
    return round(v, 3) if v is not None else None


def season_export_rows(snapshot: dict, start: dict, pu_ranking: list[dict], pu_groups: list[dict]) -> list[dict]:
    """Rows in the page's order: teams by season pace rank, rounds in calendar order. A round
    with no figure for a team (did not race, or no reading) is left out for that team."""
    events = {r["round"]: r["event_name"] for r in snapshot["rounds"]}
    starts = {
        row["key"]: {p["round"]: p for p in row["points"]}
        for row in start.get("views", {}).get("teams", {}).get("rows", [])
    }
    pu_of = {team: g["name"] for g in pu_groups for team in g["teams"]}
    pu_rank = {r["pu"]: r["rank"] for r in pu_ranking}

    out = []
    for c in snapshot["constructors"]:
        team = c["constructor"]
        pace = {t["round"]: t["value"] for t in c["trend"]["pace"]}
        quali = {t["round"]: t["value"] for t in c["trend"]["quali"]}
        team_starts = starts.get(team, {})
        pu = pu_of.get(team) if pu_rank else None
        for rnd in sorted(events):
            st = team_starts.get(rnd)
            if rnd not in pace and rnd not in quali and st is None:
                continue
            out.append({
                "year": snapshot["year"],
                "round": rnd,
                "event": events[rnd],
                "team": team,
                "race_pace_gap_s": _r(pace.get(rnd)),
                "qualifying_gap_pct": _r(quali.get(rnd)),
                "race_start_gap_pct": _r(st["gap_pct"]) if st else None,
                "race_start_measure": _MEASURE.get(st["metric"]) if st else None,
                "season_pace_rank": c["overall_rank"],
                "season_pace_gap_s": _r(c["overall_gap_s"]),
                "season_form_places": ((c.get("form") or {}).get("cumulative") or {}).get("form_places"),
                "power_unit": pu,
                "power_unit_rank": pu_rank.get(pu) if pu else None,
            })
    return out
