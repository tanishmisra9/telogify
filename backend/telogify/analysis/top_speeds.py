"""Race top speeds: each driver's per-lap top speed distribution (pure; no FastF1, no DB).

A lap's top speed is the highest SAMPLED car-data speed on a clean green-flag lap. Samples are ~240 ms
apart (~24 m at 360 km/h), so a true peak can read a little low. "Near the car ahead" is a tow PROXY,
not a measurement: the gap to the car ahead at the timing line, taking the smaller of the lap's two
line crossings (end of the previous lap, end of this one), since the top speed can fall anywhere on
the lap and neither crossing alone is closer to it.
"""

from collections import defaultdict
from statistics import median

# A tow rule of thumb (chosen with the product owner): within one second of the car ahead. It is a
# timing-line gap, not the gap on the straight where the top speed was reached.
NEAR_CAR_AHEAD_S = 1.0
KMH_TO_MPH = 0.621371
# Below this many clean laps a median is a handful of samples (2026 R8: Perez's 2 laps sorted first), so the
# driver is listed after everyone with enough laps and flagged `few_laps` for the UI to grey out.
MIN_LAPS_FOR_RANK = 5


def lap_gap(gaps: dict[tuple[str, int], float | None], driver: str, lap: int) -> float | None:
    """The smaller known gap to the car ahead at lap `lap`'s two line crossings, or None if neither is known. A negative
    gap (the timing's Position order disagreeing with who crossed the line first, e.g. derived OpenF1 positions) is not a
    gap at all: it is ignored, never read as "right behind the car ahead"."""
    known = [g for g in (gaps.get((driver, lap - 1)), gaps.get((driver, lap))) if g is not None and g >= 0]
    return min(known) if known else None


def is_near_car_ahead(gap_s: float | None) -> bool:
    return gap_s is not None and gap_s <= NEAR_CAR_AHEAD_S


def summarize(rows: list[dict]) -> dict:
    """rows: dicts with driver, lap, top_speed_kmh, gap_ahead_s. Returns `{drivers, race_max}`: one entry
    per driver (median/max km/h and mph, lap counts, every lap), sorted fastest median first, drivers with
    fewer than MIN_LAPS_FOR_RANK laps last (ties: max, then driver code, so the order is stable); `race_max` is the single fastest lap of the race."""
    by_driver: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        by_driver[r["driver"]].append(r)

    drivers = []
    for driver, laps in by_driver.items():
        laps = sorted(laps, key=lambda r: r["lap"])
        speeds = [r["top_speed_kmh"] for r in laps]
        med, mx = median(speeds), max(speeds)
        fastest = max(laps, key=lambda r: (r["top_speed_kmh"], -r["lap"]))  # earliest lap on a tie
        near = [is_near_car_ahead(r["gap_ahead_s"]) for r in laps]
        drivers.append(
            {
                "driver": driver,
                "median_kmh": med,
                "max_kmh": mx,
                "median_mph": med * KMH_TO_MPH,
                "max_mph": mx * KMH_TO_MPH,
                "fastest_lap": fastest["lap"],
                "n_laps": len(laps),
                "n_near": sum(near),
                "few_laps": len(laps) < MIN_LAPS_FOR_RANK,
                "laps": [
                    {"lap": r["lap"], "kmh": r["top_speed_kmh"], "near_car_ahead": n} for r, n in zip(laps, near)
                ],
            }
        )
    drivers.sort(key=lambda d: (d["few_laps"], -d["median_kmh"], -d["max_kmh"], d["driver"]))
    race_max = None
    if drivers:
        top = max(drivers, key=lambda d: (d["max_kmh"], d["median_kmh"]))
        race_max = {"driver": top["driver"], "kmh": top["max_kmh"], "mph": top["max_mph"], "lap": top["fastest_lap"]}
    return {"drivers": drivers, "race_max": race_max}
