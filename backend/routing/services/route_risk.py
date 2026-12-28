"""Per-checkpoint risk evaluation and per-route aggregation."""

from __future__ import annotations

from dataclasses import dataclass, field

from routing.risk.engine import RiskAssessment, RiskLevel, WeatherSample, assess
from routing.services.checkpoints import Checkpoint
from routing.services.weather import WeatherReading

UNAVAILABLE_BEYOND_HORIZON = "beyond_forecast_horizon"
UNAVAILABLE_MISSING_DATA = "forecast_missing"


@dataclass(frozen=True)
class CheckpointRisk:
    checkpoint: Checkpoint
    reading: WeatherReading | None
    assessment: RiskAssessment | None
    unavailable_reason: str | None = None

    @property
    def available(self) -> bool:
        return self.assessment is not None


def evaluate(
    checkpoint: Checkpoint, reading: WeatherReading | None, load_lb: float, unavailable_reason: str | None = None
) -> CheckpointRisk:
    if reading is None:
        return CheckpointRisk(checkpoint, None, None, unavailable_reason or UNAVAILABLE_MISSING_DATA)
    sample = WeatherSample(wind_mph=reading.wind_mph, rain_in_hr=reading.rain_in_hr, snow_in_hr=reading.snow_in_hr)
    return CheckpointRisk(checkpoint, reading, assess(sample, load_lb))


class RouteStatus:
    OK = "ok"
    NO_TRAVEL = "no_travel"
    INCOMPLETE = "incomplete"


@dataclass(frozen=True)
class RouteRiskSummary:
    miles_by_level: dict[RiskLevel, float]
    unavailable_miles: float
    average_risk: float | None  # mileage-weighted mean severity (0=Low … 4=No Travel)
    max_level: RiskLevel | None
    no_travel_checkpoints: list[int] = field(default_factory=list)
    unavailable_checkpoints: list[int] = field(default_factory=list)

    @property
    def status(self) -> str:
        # A known No Travel condition outranks missing data elsewhere on the route.
        if self.no_travel_checkpoints:
            return RouteStatus.NO_TRAVEL
        if self.unavailable_checkpoints:
            return RouteStatus.INCOMPLETE
        return RouteStatus.OK

    def miles(self, level: RiskLevel) -> float:
        return self.miles_by_level.get(level, 0.0)


def summarize(results: list[CheckpointRisk]) -> RouteRiskSummary:
    miles = {level: 0.0 for level in RiskLevel}
    unavailable_miles = 0.0
    weighted = 0.0
    no_travel, unavailable = [], []
    for r in results:
        span = r.checkpoint.coverage_mi
        if r.assessment is None:
            unavailable_miles += span
            unavailable.append(r.checkpoint.index)
            continue
        level = r.assessment.overall
        miles[level] += span
        weighted += span * int(level)
        if level == RiskLevel.NO_TRAVEL:
            no_travel.append(r.checkpoint.index)
    assessed = sum(miles.values())
    levels = [r.assessment.overall for r in results if r.assessment is not None]
    return RouteRiskSummary(
        miles_by_level=miles,
        unavailable_miles=unavailable_miles,
        average_risk=weighted / assessed if assessed > 0 else None,
        max_level=max(levels) if levels else None,
        no_travel_checkpoints=no_travel,
        unavailable_checkpoints=unavailable,
    )
