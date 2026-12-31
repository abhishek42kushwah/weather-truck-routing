"""End-to-end trip analysis: routes -> checkpoints -> forecasts -> risk -> recommendation."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from routing.exceptions import ServiceError
from routing.risk.engine import RiskLevel, threshold_table
from routing.services import routing, weather
from routing.services.checkpoints import Checkpoint, build_checkpoints, segment_coordinates
from routing.services.geo import LatLon, simplify_indices
from routing.services.recommendation import Candidate, recommend
from routing.services.route_risk import UNAVAILABLE_BEYOND_HORIZON, CheckpointRisk, evaluate, summarize

logger = logging.getLogger(__name__)

ROUTE_IDS = "ABC"
DEPARTURE_GRACE = timedelta(minutes=30)  # allow "leaving now" despite form-filling time
MAX_DEPARTURE_AHEAD = timedelta(days=14)  # leaves forecast coverage for multi-day trips
GEOMETRY_TOLERANCE_DEG = 0.0008  # ~80 m; invisible at route-overview zoom levels
COORD_PRECISION = 5


class InvalidTripError(ServiceError):
    status_code = 400
    code = "invalid_trip"


@dataclass(frozen=True)
class TripRequest:
    origin: dict  # {"label", "lat", "lon"}
    destination: dict
    departure_local: datetime  # naive, in the origin's local time
    load_lb: float
    interval_mi: int

    @property
    def origin_point(self) -> LatLon:
        return (self.origin["lat"], self.origin["lon"])

    @property
    def destination_point(self) -> LatLon:
        return (self.destination["lat"], self.destination["lon"])


def resolve_departure(req: TripRequest, now: datetime | None = None) -> tuple[datetime, str]:
    """Interprets the departure as wall-clock time at the origin and converts it to UTC."""
    now = now or datetime.now(UTC)
    tz_name = weather.get_timezone(req.origin_point)
    try:
        tz = ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        tz_name, tz = "UTC", ZoneInfo("UTC")
    departure_utc = req.departure_local.replace(tzinfo=tz).astimezone(UTC)
    if departure_utc < now - DEPARTURE_GRACE:
        raise InvalidTripError(
            "Departure time is in the past.", details={"departure": [f"Must be in the future ({tz_name} time)."]}
        )
    if departure_utc > min(now + MAX_DEPARTURE_AHEAD, weather.forecast_limit(now)):
        raise InvalidTripError(
            "Departure is beyond the weather forecast range.",
            details={"departure": [f"Must be within {MAX_DEPARTURE_AHEAD.days} days from now."]},
        )
    return departure_utc, tz_name


def analyze_trip(req: TripRequest, now: datetime | None = None) -> dict:
    now = now or datetime.now(UTC)
    departure_utc, tz_name = resolve_departure(req, now)
    routes = routing.get_routes(req.origin_point, req.destination_point)
    checkpoints = [build_checkpoints(r, departure_utc, req.interval_mi) for r in routes]

    horizon = weather.forecast_limit(now)
    all_etas = [cp.eta for cps in checkpoints for cp in cps]
    window_end = min(max(all_etas), horizon)
    in_range = [cp for cps in checkpoints for cp in cps if cp.eta <= horizon]
    series = weather.fetch_hourly([cp.position for cp in in_range], departure_utc, window_end) if in_range else {}

    route_payloads, candidates = [], []
    for route_id, route, cps in zip(ROUTE_IDS, routes, checkpoints, strict=False):
        results = [_evaluate_checkpoint(cp, series, horizon, req.load_lb) for cp in cps]
        summary = summarize(results)
        name = f"Route {route_id}"
        candidates.append(Candidate(route_id, name, route.duration_s, summary))
        route_payloads.append(_route_payload(route_id, name, route, results, summary, departure_utc))

    recommendation = recommend(candidates)
    for payload in route_payloads:
        rank = recommendation.ranking.index(payload["id"]) + 1 if payload["id"] in recommendation.ranking else None
        payload["rank"] = rank

    notices = []
    if len(routes) < routing.MAX_ROUTES:
        notices.append(
            f"The routing provider found only {len(routes)} distinct truck route"
            f"{'s' if len(routes) != 1 else ''} for this trip; no routes were fabricated."
        )
    if len(in_range) < len(all_etas):
        notices.append("Part of the trip arrives after the forecast horizon; those checkpoints have no forecast.")

    logger.info(
        "trip analyzed",
        extra={
            "routes": len(routes),
            "checkpoints": sum(len(c) for c in checkpoints),
            "recommendation": recommendation.status,
        },
    )
    return {
        "timezone": tz_name,
        "departure_utc": departure_utc.isoformat(),
        "forecast": {
            "provider": weather.source_label(series.values()),
            "generated_at": now.isoformat(),
            "horizon_end_utc": horizon.isoformat(),
        },
        "routes": route_payloads,
        "recommendation": recommendation.as_dict(),
        "notices": notices,
        "thresholds": threshold_table(),
    }


def _evaluate_checkpoint(
    cp: Checkpoint, series: dict[LatLon, weather.HourlySeries], horizon: datetime, load_lb: float
) -> CheckpointRisk:
    if cp.eta > horizon:
        return evaluate(cp, None, load_lb, UNAVAILABLE_BEYOND_HORIZON)
    s = series.get(weather.snap(cp.position))
    return evaluate(cp, s.reading_at(cp.eta) if s else None, load_lb)


def _round_coords(coords: list[LatLon]) -> list[list[float]]:
    return [[round(lat, COORD_PRECISION), round(lon, COORD_PRECISION)] for lat, lon in coords]


def _route_payload(
    route_id: str,
    name: str,
    route: routing.Route,
    results: list[CheckpointRisk],
    summary,
    departure_utc: datetime,
) -> dict:
    keep = simplify_indices(route.shape, GEOMETRY_TOLERANCE_DEG)
    segments = []
    for r in results:
        cp = r.checkpoint
        if cp.coverage_mi <= 0:
            continue
        segments.append(
            {
                "checkpoint": cp.index,
                "level": r.assessment.overall.label if r.assessment else None,
                "coords": _round_coords(segment_coordinates(route, cp.coverage_start_mi, cp.coverage_end_mi, keep)),
            }
        )
    lats = [p[0] for p in route.shape]
    lons = [p[1] for p in route.shape]
    return {
        "id": route_id,
        "name": name,
        "label": route.label,
        "source": route.source,
        "distance_mi": round(route.distance_mi, 2),
        "duration_s": round(route.duration_s),
        "arrival_utc": (departure_utc + timedelta(seconds=route.duration_s)).isoformat(timespec="seconds"),
        "major_roads": route.major_roads,
        "bbox": [[min(lats), min(lons)], [max(lats), max(lons)]],
        "risk": {
            "status": summary.status,
            "miles": {level.label: round(summary.miles(level), 2) for level in RiskLevel},
            "unavailable_miles": round(summary.unavailable_miles, 2),
            "average_risk": None if summary.average_risk is None else round(summary.average_risk, 4),
            "max_level": summary.max_level.label if summary.max_level is not None else None,
            "no_travel_checkpoints": summary.no_travel_checkpoints,
            "unavailable_checkpoints": summary.unavailable_checkpoints,
        },
        "checkpoint_count": len(results),
        "checkpoints": [_checkpoint_payload(r) for r in results],
        "segments": segments,
    }


def _checkpoint_payload(r: CheckpointRisk) -> dict:
    cp = r.checkpoint
    reading = r.reading
    return {
        "index": cp.index,
        "lat": round(cp.position[0], COORD_PRECISION),
        "lon": round(cp.position[1], COORD_PRECISION),
        "distance_mi": round(cp.distance_mi, 2),
        "elapsed_s": round(cp.elapsed_s),
        "eta_utc": cp.eta.isoformat(timespec="seconds"),
        "coverage_mi": [round(cp.coverage_start_mi, 2), round(cp.coverage_end_mi, 2)],
        "status": "ok" if r.available else "unavailable",
        "unavailable_reason": r.unavailable_reason,
        # Raw provider values are passed through unrounded.
        "weather": None
        if reading is None
        else {
            "wind_mph": reading.wind_mph,
            "gust_mph": reading.gust_mph,
            "rain_in_hr": reading.rain_in_hr,
            "snow_in_hr": reading.snow_in_hr,
            "valid_hour_utc": reading.valid_hour.isoformat(),
        },
        "risk": r.assessment.as_dict() if r.assessment else None,
    }
