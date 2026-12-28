"""Route generation via Valhalla (truck costing).

Valhalla returns at most `alternates` extra routes, and for long trips it often finds
fewer than requested. When that happens we ask Valhalla for genuinely different routes
by re-running the request with documented preference variants (shortest distance,
avoid tolls, reduced highway preference). Every route returned is a real routing-engine
result, labelled with how it was produced; near-duplicates are discarded. If three
distinct routes still cannot be found, the caller reports fewer than three.
"""

from __future__ import annotations

import hashlib
import logging
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

from django.conf import settings
from django.core.cache import cache

from routing.exceptions import ExternalServiceError, NoRouteFoundError
from routing.services.geo import LatLon, decode_polyline, haversine_mi
from routing.services.http import request_json

logger = logging.getLogger(__name__)

PROVIDER = "Valhalla routing"
MAX_ROUTES = 3
ROUTE_CACHE_SECONDS = 30 * 60
DUPLICATE_OVERLAP = 0.90  # share of shape points in common above which routes are "the same"
ROUTE_TIMEOUT_SECONDS = 45
VALHALLA_DISTANCE_LIMIT_CODE = 154  # "Path distance exceeds the max distance limit"

# (source key, human label, truck costing options)
VARIANTS: tuple[tuple[str, str, dict], ...] = (
    ("variant_shortest", "Shortest-distance variant", {"shortest": True}),
    ("variant_no_tolls", "Toll-avoiding variant", {"use_tolls": 0.0}),
    ("variant_fewer_highways", "Reduced-highway variant", {"use_highways": 0.2}),
)


@dataclass
class Route:
    source: str
    label: str
    distance_mi: float
    duration_s: float
    shape: list[LatLon]
    cum_mi: list[float]  # cumulative road distance at each shape point
    cum_s: list[float]  # cumulative travel time at each shape point
    major_roads: list[str] = field(default_factory=list)


def _cache_key(origin: LatLon, destination: LatLon) -> str:
    raw = f"{origin[0]:.5f},{origin[1]:.5f}|{destination[0]:.5f},{destination[1]:.5f}"
    return "routes:" + hashlib.sha1(raw.encode()).hexdigest()


def get_routes(origin: LatLon, destination: LatLon) -> list[Route]:
    """Returns up to three distinct truck routes, primary (fastest) first."""
    key = _cache_key(origin, destination)
    cached = cache.get(key)
    if cached is not None:
        return cached

    # Valhalla rarely returns two alternates for long trips, so the first variant is
    # requested alongside the primary request; later variants only if still needed.
    with ThreadPoolExecutor(max_workers=2) as pool:
        primary = pool.submit(_request, origin, destination, alternates=MAX_ROUTES - 1, costing_options={})
        first_variant = pool.submit(_variant, origin, destination, VARIANTS[0])
        trips = primary.result()
        prefetched = first_variant.result()

    routes: list[Route] = []
    for i, trip in enumerate(trips):
        source, label = ("primary", "Fastest truck route") if i == 0 else ("alternate", "Alternative route")
        _add_if_distinct(routes, _parse_trip(trip, source, label))

    for i, variant in enumerate(VARIANTS):
        if len(routes) >= MAX_ROUTES:
            break
        candidate = prefetched if i == 0 else _variant(origin, destination, variant)
        if candidate is not None:
            _add_if_distinct(routes, candidate)

    logger.info("routes generated", extra={"count": len(routes), "sources": [r.source for r in routes]})
    cache.set(key, routes, ROUTE_CACHE_SECONDS)
    return routes


def _variant(origin: LatLon, destination: LatLon, variant: tuple[str, str, dict]) -> Route | None:
    source, label, options = variant
    try:
        trips = _request(origin, destination, alternates=0, costing_options=options)
    except (ExternalServiceError, NoRouteFoundError) as exc:
        # A failing optional variant must not discard routes we already have.
        logger.warning("route variant failed", extra={"variant": source, "error": str(exc)})
        return None
    return _parse_trip(trips[0], source, label)


def _request(origin: LatLon, destination: LatLon, *, alternates: int, costing_options: dict) -> list[dict]:
    payload = {
        "locations": [
            {"lat": origin[0], "lon": origin[1], "type": "break"},
            {"lat": destination[0], "lon": destination[1], "type": "break"},
        ],
        "costing": "truck",
        "costing_options": {"truck": costing_options} if costing_options else {},
        "units": "miles",
        "alternates": alternates,
        "directions_options": {"units": "miles", "directions_type": "maneuvers"},
    }
    try:
        body = request_json(
            PROVIDER, "POST", f"{settings.VALHALLA_URL}/route", json=payload, timeout=ROUTE_TIMEOUT_SECONDS
        )
    except ExternalServiceError as exc:
        upstream = exc.details.get("body")
        if isinstance(upstream, dict) and exc.details.get("status") == 400 and upstream.get("error_code"):
            # Valhalla's 4xx codes (e.g. 442 "No path could be found") are domain outcomes.
            if upstream["error_code"] == VALHALLA_DISTANCE_LIMIT_CODE:
                raise NoRouteFoundError(
                    "This trip exceeds the routing server's distance limit (about 930 miles straight-line "
                    "on the public Valhalla server). Choose closer locations, or set VALHALLA_URL to a "
                    "self-hosted Valhalla instance.",
                    details={"provider_code": upstream["error_code"]},
                ) from exc
            raise NoRouteFoundError(
                f"No truck route could be found: {upstream.get('error', 'unknown reason')}",
                details={"provider_code": upstream.get("error_code")},
            ) from exc
        raise
    trips = [body["trip"]] + [alt["trip"] for alt in body.get("alternates", [])]
    if not trips or not trips[0].get("legs"):
        raise NoRouteFoundError("The routing provider returned no route.")
    return trips


def _parse_trip(trip: dict, source: str, label: str) -> Route:
    leg = trip["legs"][0]  # two break locations -> exactly one leg
    shape = decode_polyline(leg["shape"], precision=6)
    cum_mi, cum_s = _profile(shape, leg["maneuvers"])
    summary = trip["summary"]
    return Route(
        source=source,
        label=label,
        distance_mi=float(summary["length"]),
        duration_s=float(summary["time"]),
        shape=shape,
        cum_mi=cum_mi,
        cum_s=cum_s,
        major_roads=_major_roads(leg["maneuvers"]),
    )


def _profile(shape: list[LatLon], maneuvers: list[dict]) -> tuple[list[float], list[float]]:
    """Cumulative distance/time at every shape point.

    Valhalla gives road length and travel time per maneuver; within a maneuver both are
    distributed in proportion to the geometric length of each shape segment. This keeps
    ETAs faithful to the provider's speed model (slow city streets vs. interstates).
    """
    n = len(shape)
    seg_mi = [0.0] * n  # seg_mi[j] = length of segment (j-1 -> j)
    seg_s = [0.0] * n
    for m in maneuvers:
        begin, end = m["begin_shape_index"], m["end_shape_index"]
        if end <= begin:
            continue
        geo = [haversine_mi(shape[j - 1], shape[j]) for j in range(begin + 1, end + 1)]
        total_geo = sum(geo)
        count = end - begin
        for k, j in enumerate(range(begin + 1, end + 1)):
            share = geo[k] / total_geo if total_geo > 0 else 1 / count
            seg_mi[j] = float(m["length"]) * share
            seg_s[j] = float(m["time"]) * share
    cum_mi, cum_s = [0.0] * n, [0.0] * n
    for j in range(1, n):
        cum_mi[j] = cum_mi[j - 1] + seg_mi[j]
        cum_s[j] = cum_s[j - 1] + seg_s[j]
    return cum_mi, cum_s


def _major_roads(maneuvers: list[dict], limit: int = 3) -> list[str]:
    miles: Counter[str] = Counter()
    for m in maneuvers:
        for name in m.get("street_names", [])[:1]:
            miles[name] += float(m.get("length", 0))
    return [name for name, _ in miles.most_common(limit)]


def _signature(route: Route) -> set[tuple[float, float]]:
    return {(round(lat, 4), round(lon, 4)) for lat, lon in route.shape}


def overlap_ratio(a: Route, b: Route) -> float:
    """Share of the smaller route's shape points that also lie on the other route."""
    sa, sb = _signature(a), _signature(b)
    smaller = min(len(sa), len(sb)) or 1
    return len(sa & sb) / smaller


def _add_if_distinct(routes: list[Route], candidate: Route) -> None:
    if all(overlap_ratio(existing, candidate) < DUPLICATE_OVERLAP for existing in routes):
        routes.append(candidate)
