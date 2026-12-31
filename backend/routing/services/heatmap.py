"""Weather intensity grid along the trip corridor for 0–48 h after departure.

Points are sampled along every route at a regular spacing plus one lateral offset on
each side (so the grid covers a corridor rather than a line), then de-duplicated on a
coarse grid. All 49 hourly frames are fetched in one go so the client's forecast
slider never waits on the network.

This is a corridor sample of point forecasts, not a radar or gridded raster product:
the providers offer point forecasts only.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from itertools import pairwise

from routing.risk.engine import threshold_table
from routing.services import weather
from routing.services.geo import LatLon, bearing_deg, destination, haversine_mi, interpolate, locate_along

FORECAST_HOURS = 48
MAX_POINTS = 180
MIN_SPACING_MI = 12.0
SAMPLES_PER_ROUTE = 32


def _polyline(route_payload: dict) -> list[LatLon]:
    coords: list[LatLon] = []
    for seg in route_payload["segments"]:
        for lat, lon in seg["coords"]:
            if not coords or coords[-1] != (lat, lon):
                coords.append((lat, lon))
    return coords


def corridor_points(route_payloads: list[dict]) -> tuple[list[LatLon], float]:
    lines = [_polyline(r) for r in route_payloads]
    lines = [line for line in lines if len(line) >= 2]
    longest = max((sum(haversine_mi(a, b) for a, b in pairwise(line)) for line in lines), default=0.0)
    spacing = max(MIN_SPACING_MI, longest / SAMPLES_PER_ROUTE)

    while True:
        points = _sample(lines, spacing)
        if len(points) <= MAX_POINTS:
            return points, spacing
        spacing *= 1.25


def _sample(lines: list[list[LatLon]], spacing: float) -> list[LatLon]:
    cell_deg = spacing / 69.0 * 0.7  # de-dup cell slightly smaller than the spacing
    seen: dict[tuple[int, int], LatLon] = {}
    for line in lines:
        cum = [0.0]
        for a, b in pairwise(line):
            cum.append(cum[-1] + haversine_mi(a, b))
        d = 0.0
        while d <= cum[-1]:
            i, frac = locate_along(cum, d)
            center = interpolate(line[i], line[i + 1], frac)
            heading = bearing_deg(line[i], line[i + 1])
            for offset in (0.0, spacing, -spacing):
                p = center if offset == 0 else destination(center, heading + 90, offset)
                key = (round(p[0] / cell_deg), round(p[1] / cell_deg))
                seen.setdefault(key, p)
            d += spacing
    return list(seen.values())


def build_heatmap(analysis_result: dict, now: datetime | None = None) -> dict:
    departure = datetime.fromisoformat(analysis_result["departure_utc"])
    start = weather.floor_hour(departure)
    horizon = weather.forecast_limit(now)
    end = min(start + timedelta(hours=FORECAST_HOURS), horizon)
    hours = int((end - start).total_seconds() // 3600) + 1

    points, spacing = corridor_points(analysis_result["routes"])
    series = weather.fetch_hourly(points, start, end) if points and hours > 0 else {}

    layers: dict[str, list[list[float | None]]] = {"wind": [], "rain": [], "snow": []}
    kept_points = []
    for p in points:
        s = series.get(weather.snap(p))
        if s is None:
            continue
        kept_points.append([round(p[0], 4), round(p[1], 4)])
        offset = int((start - s.start).total_seconds() // 3600)
        for name, column in (("wind", s.wind_mph), ("rain", s.rain_in), ("snow", s.snow_in)):
            frame = list(column[offset : offset + hours])
            layers[name].append([None if v is None else round(v, 4) for v in frame])

    return {
        "start_utc": start.isoformat(),
        "hours": hours,
        "requested_hours": FORECAST_HOURS + 1,
        "spacing_mi": round(spacing, 1),
        "points": kept_points,
        "layers": layers,
        "units": {"wind": "mph", "rain": "in/hr", "snow": "in/hr"},
        "thresholds": threshold_table(),
        "provider": weather.source_label(series.values()),
    }
