from datetime import timedelta
from itertools import pairwise

import pytest

from routing.services.checkpoints import build_checkpoints, checkpoint_distances
from routing.services.geo import decode_polyline, haversine_mi, simplify_indices
from routing.tests.factories import DEPARTURE, straight_route


@pytest.mark.parametrize(
    "total, interval, expected",
    [
        (100, 25, [0, 25, 50, 75, 100]),
        (101, 25, [0, 25, 50, 75, 100, 101]),
        (100.3, 25, [0, 25, 50, 75, 100.3]),  # 100 is within 0.5 mi of the destination
        (10, 25, [0, 10]),
        (100, 10, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]),
        (120, 50, [0, 50, 100, 120]),
    ],
)
def test_checkpoint_distances(total, interval, expected):
    assert checkpoint_distances(total, interval) == pytest.approx(expected)


def test_invalid_interval():
    with pytest.raises(ValueError):
        checkpoint_distances(100, 0)


@pytest.mark.parametrize("interval", [10, 25, 50])
def test_coverage_partitions_the_route(interval):
    route = straight_route(miles=137)
    cps = build_checkpoints(route, DEPARTURE, interval)
    assert cps[0].coverage_start_mi == 0
    assert cps[-1].coverage_end_mi == pytest.approx(route.cum_mi[-1])
    for prev, nxt in pairwise(cps):
        assert prev.coverage_end_mi == pytest.approx(nxt.coverage_start_mi)
    assert sum(cp.coverage_mi for cp in cps) == pytest.approx(route.cum_mi[-1])


def test_profile_matches_provider_totals():
    route = straight_route(miles=100, mph_segments=(60, 30))
    assert route.cum_mi[-1] == pytest.approx(100)
    assert route.cum_s[-1] == pytest.approx(route.duration_s)


def test_arrival_time_follows_maneuver_speeds():
    # First 50 mi at 60 mph (50 min), last 50 mi at 30 mph (100 min).
    route = straight_route(miles=100, mph_segments=(60, 30))
    cps = {round(cp.distance_mi): cp for cp in build_checkpoints(route, DEPARTURE, 25)}
    assert cps[0].eta == DEPARTURE
    assert cps[25].elapsed_s == pytest.approx(25 * 60, rel=1e-3)
    assert cps[50].elapsed_s == pytest.approx(50 * 60, rel=1e-3)
    assert cps[75].elapsed_s == pytest.approx(50 * 60 + 50 * 60, rel=1e-3)
    assert cps[100].eta == pytest.approx(DEPARTURE + timedelta(minutes=150), abs=timedelta(seconds=1))


def test_checkpoint_positions_lie_on_route_at_their_distance():
    route = straight_route(miles=100)
    for cp in build_checkpoints(route, DEPARTURE, 25):
        assert haversine_mi(route.shape[0], cp.position) == pytest.approx(cp.distance_mi, rel=0.01, abs=0.05)


def test_decode_polyline_reference_example():
    # Example from Google's encoded polyline documentation (precision 5).
    coords = decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", precision=5)
    assert [c for p in coords for c in p] == pytest.approx([38.5, -120.2, 40.7, -120.95, 43.252, -126.453])


def test_haversine_one_degree_latitude():
    assert haversine_mi((0, 0), (1, 0)) == pytest.approx(69.09, rel=1e-3)


def test_simplify_keeps_endpoints_and_corners():
    line = [(0, 0), (0, 1), (0, 2), (1, 2), (2, 2)]
    assert simplify_indices(line, 0.01) == [0, 2, 4]
