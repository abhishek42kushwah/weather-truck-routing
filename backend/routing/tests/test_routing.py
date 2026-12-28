import pytest

from routing.services import routing
from routing.tests.factories import straight_route


def encode(coords, precision=6):
    """Reference polyline encoder used to build Valhalla-like fixtures."""
    factor = 10**precision
    out, prev = [], (0, 0)
    for lat, lon in coords:
        cur = (round(lat * factor), round(lon * factor))
        for delta in (cur[0] - prev[0], cur[1] - prev[1]):
            value = ~(delta << 1) if delta < 0 else delta << 1
            while value >= 0x20:
                out.append(chr((0x20 | (value & 0x1F)) + 63))
                value >>= 5
            out.append(chr(value + 63))
        prev = cur
    return "".join(out)


def test_parse_trip_builds_profile_and_roads():
    shape = [(35.0, -100.0), (35.05, -100.0), (35.1, -100.0), (35.1, -99.9)]
    trip = {
        "summary": {"length": 12.6, "time": 900},
        "legs": [
            {
                "shape": encode(shape),
                "maneuvers": [
                    {
                        "begin_shape_index": 0,
                        "end_shape_index": 2,
                        "length": 6.9,
                        "time": 400,
                        "street_names": ["I 35"],
                    },
                    {
                        "begin_shape_index": 2,
                        "end_shape_index": 3,
                        "length": 5.7,
                        "time": 500,
                        "street_names": ["US 60"],
                    },
                    {"begin_shape_index": 3, "end_shape_index": 3, "length": 0, "time": 0},
                ],
            }
        ],
    }
    route = routing._parse_trip(trip, "primary", "Fastest")
    assert [c for p in route.shape for c in p] == pytest.approx([c for p in shape for c in p])
    assert route.cum_mi[2] == pytest.approx(6.9)
    assert route.cum_s[2] == pytest.approx(400)
    assert route.cum_mi[-1] == pytest.approx(12.6)
    assert route.cum_s[-1] == pytest.approx(900)
    assert route.major_roads == ["I 35", "US 60"]


def test_identical_routes_are_deduplicated():
    routes = []
    routing._add_if_distinct(routes, straight_route(100))
    routing._add_if_distinct(routes, straight_route(100, source="variant_shortest"))
    assert len(routes) == 1


def test_distinct_routes_are_kept():
    a = straight_route(100)
    b = straight_route(100)
    b.shape = [(lat, lon + 0.5) for lat, lon in b.shape]
    routes = []
    routing._add_if_distinct(routes, a)
    routing._add_if_distinct(routes, b)
    assert len(routes) == 2
    assert routing.overlap_ratio(a, b) == 0


def test_overlap_is_measured_in_miles_not_shape_points():
    # 95 mi of shared interstate (few points), then 5 mi through different, densely mapped streets.
    trunk = [(35.0 + i * 0.1, -100.0) for i in range(11)]
    a, b = straight_route(100), straight_route(100)
    for route, side in ((a, 1), (b, -1)):
        route.shape = trunk + [(36.0, -100.0 + side * i * 0.0002) for i in range(1, 200)]
        route.cum_mi = [i * 9.5 for i in range(11)] + [95 + i * 5 / 199 for i in range(1, 200)]
    assert routing.overlap_ratio(a, b) == pytest.approx(0.95)
    routes = [a]
    routing._add_if_distinct(routes, b)
    assert routes == [a]
