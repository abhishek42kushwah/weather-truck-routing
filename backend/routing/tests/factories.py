"""Synthetic test fixtures (never used outside tests)."""

from datetime import UTC, datetime, timedelta
from itertools import pairwise

from routing.services.geo import haversine_mi
from routing.services.routing import Route, _profile
from routing.services.weather import HourlySeries


def straight_route(
    miles: float = 100.0, mph_segments: tuple[float, ...] = (60.0,), points: int = 101, source: str = "primary"
) -> Route:
    """A north-bound route along a meridian whose maneuvers drive at the given speeds.

    The route is split into len(mph_segments) equal maneuvers.
    """
    deg = miles / 69.0  # approx degrees of latitude
    shape = [(35.0 + deg * i / (points - 1), -100.0) for i in range(points)]
    geo_total = sum(haversine_mi(a, b) for a, b in pairwise(shape))
    n = len(mph_segments)
    bounds = [round(i * (points - 1) / n) for i in range(n + 1)]
    maneuvers = []
    for k, mph in enumerate(mph_segments):
        length = miles / n
        maneuvers.append(
            {
                "begin_shape_index": bounds[k],
                "end_shape_index": bounds[k + 1],
                "length": length,
                "time": length / mph * 3600,
            }
        )
    maneuvers.append({"begin_shape_index": points - 1, "end_shape_index": points - 1, "length": 0, "time": 0})
    cum_mi, cum_s = _profile(shape, maneuvers)
    assert abs(geo_total - miles) / miles < 0.01
    return Route(
        source=source,
        label="Test route",
        distance_mi=miles,
        duration_s=sum(m["time"] for m in maneuvers),
        shape=shape,
        cum_mi=cum_mi,
        cum_s=cum_s,
    )


def series(
    start: datetime,
    hours: int = 72,
    wind=lambda h: 5.0,
    rain=lambda h: 0.0,
    snow=lambda h: 0.0,
) -> HourlySeries:
    return HourlySeries(
        start=start,
        wind_mph=tuple(wind(h) for h in range(hours)),
        gust_mph=tuple(wind(h) + 5 for h in range(hours)),
        rain_in=tuple(rain(h) for h in range(hours)),
        snow_in=tuple(snow(h) for h in range(hours)),
    )


NOW = datetime(2026, 12, 28, 12, 0, tzinfo=UTC)
DEPARTURE = NOW + timedelta(hours=2)
