"""Weather checkpoint placement along a route.

Checkpoints sit at the origin, every `interval_mi` road miles, and the destination.
Each checkpoint "covers" the road from the midpoint with its previous checkpoint to the
midpoint with its next one; these coverage spans partition the route and are what risk
miles are counted over.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from routing.services.geo import LatLon, interpolate, locate_along
from routing.services.routing import Route

ALLOWED_INTERVALS_MI = (10, 25, 50)
DEFAULT_INTERVAL_MI = 25
# A regular checkpoint closer than this to the destination is merged into it.
MIN_GAP_TO_DESTINATION_MI = 0.5


@dataclass(frozen=True)
class Checkpoint:
    index: int
    position: LatLon
    distance_mi: float  # road miles from origin
    elapsed_s: float  # drive time from departure
    eta: datetime  # UTC
    coverage_start_mi: float
    coverage_end_mi: float

    @property
    def coverage_mi(self) -> float:
        return self.coverage_end_mi - self.coverage_start_mi


def checkpoint_distances(total_mi: float, interval_mi: float) -> list[float]:
    if interval_mi <= 0:
        raise ValueError("interval must be positive")
    distances = [0.0]
    d = float(interval_mi)
    while d < total_mi - MIN_GAP_TO_DESTINATION_MI:
        distances.append(d)
        d += interval_mi
    if total_mi > 0:
        distances.append(total_mi)
    return distances


def position_at(route: Route, distance_mi: float) -> tuple[LatLon, float]:
    """Point on the route and cumulative drive seconds at a given road distance."""
    i, frac = locate_along(route.cum_mi, distance_mi)
    if len(route.shape) == 1:
        return route.shape[0], 0.0
    point = interpolate(route.shape[i], route.shape[i + 1], frac)
    seconds = route.cum_s[i] + (route.cum_s[i + 1] - route.cum_s[i]) * frac
    return point, seconds


def build_checkpoints(route: Route, departure_utc: datetime, interval_mi: float) -> list[Checkpoint]:
    # Profile distances are the authoritative road miles (they sum to the provider's total).
    total = route.cum_mi[-1]
    distances = checkpoint_distances(total, interval_mi)
    checkpoints = []
    for idx, d in enumerate(distances):
        point, seconds = position_at(route, d)
        start = 0.0 if idx == 0 else (distances[idx - 1] + d) / 2
        end = total if idx == len(distances) - 1 else (d + distances[idx + 1]) / 2
        checkpoints.append(
            Checkpoint(
                index=idx,
                position=point,
                distance_mi=d,
                elapsed_s=seconds,
                eta=departure_utc + timedelta(seconds=seconds),
                coverage_start_mi=start,
                coverage_end_mi=end,
            )
        )
    return checkpoints


def segment_coordinates(route: Route, start_mi: float, end_mi: float, keep: list[int]) -> list[LatLon]:
    """Coordinates of the route between two road distances, using only `keep` shape indices
    (a simplified geometry) plus exact interpolated end points."""
    start_point, _ = position_at(route, start_mi)
    end_point, _ = position_at(route, end_mi)
    inner = [route.shape[i] for i in keep if start_mi < route.cum_mi[i] < end_mi]
    return [start_point, *inner, end_point]
