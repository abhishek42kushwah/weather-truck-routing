"""Weather risk engine.

Pure functions with no I/O, Django or provider dependencies. Implements exactly the
assessment's threshold table and load rules.

Severity ordering: LOW < MODERATE < HIGH < SEVERE < NO_TRAVEL.

Boundary interpretation (the assessment's ranges share their endpoints, e.g. wind
"25-34" and "35-44", rain "0.10-0.25" and "0.25-0.50"):

* Every band is lower-inclusive: a value equal to a band's lower bound belongs to
  that band (wind 35 -> High, rain 0.25 -> High, snow 1.0 -> High). This matches the
  wind row, whose bands are explicitly "<25" / "25-34" / ... / ">=55".
* Rain and snow "No Travel" is strictly greater than the top bound (">1.00", ">3.0"),
  so exactly 1.00 in/hr rain or 3.0 in/hr snow is Severe.
* Values between integer wind bands (e.g. 34.5 mph) fall in the lower band, because
  bands are contiguous half-open intervals [lower, next_lower).

Raw measurements are never rounded before classification.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum


class RiskLevel(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def label(self) -> str:
        return _LABELS[self]


_LABELS = {
    RiskLevel.LOW: "Low",
    RiskLevel.MODERATE: "Moderate",
    RiskLevel.HIGH: "High",
    RiskLevel.SEVERE: "Severe",
    RiskLevel.NO_TRAVEL: "No Travel",
}

# Lower bounds (inclusive) of Moderate, High, Severe for each condition.
WIND_MPH_BOUNDS = (25.0, 35.0, 45.0)
WIND_NO_TRAVEL_MPH = 55.0  # >= 55 mph
RAIN_IN_HR_BOUNDS = (0.10, 0.25, 0.50)
RAIN_NO_TRAVEL_IN_HR = 1.00  # strictly greater than
SNOW_IN_HR_BOUNDS = (0.5, 1.0, 2.0)
SNOW_NO_TRAVEL_IN_HR = 3.0  # strictly greater than

# Load rules.
LOAD_NO_TRAVEL_LB = 30_000  # 45-54 mph wind with load > 30,000 lb -> No Travel
LOAD_SEVERE_LB = 40_000  # 35-44 mph wind with load > 40,000 lb -> Severe


def _banded(value: float, bounds: tuple[float, float, float]) -> RiskLevel:
    moderate, high, severe = bounds
    if value >= severe:
        return RiskLevel.SEVERE
    if value >= high:
        return RiskLevel.HIGH
    if value >= moderate:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def classify_wind(mph: float) -> RiskLevel:
    if mph >= WIND_NO_TRAVEL_MPH:
        return RiskLevel.NO_TRAVEL
    return _banded(mph, WIND_MPH_BOUNDS)


def classify_rain(in_per_hr: float) -> RiskLevel:
    if in_per_hr > RAIN_NO_TRAVEL_IN_HR:
        return RiskLevel.NO_TRAVEL
    return _banded(in_per_hr, RAIN_IN_HR_BOUNDS)


def classify_snow(in_per_hr: float) -> RiskLevel:
    if in_per_hr > SNOW_NO_TRAVEL_IN_HR:
        return RiskLevel.NO_TRAVEL
    return _banded(in_per_hr, SNOW_IN_HR_BOUNDS)


def load_adjusted_wind_level(mph: float, load_lb: float) -> tuple[RiskLevel, str | None]:
    """Applies the assessment's load rules to a wind reading.

    Returns the load-adjusted wind level and a description of the rule applied (None
    when the load does not change the outcome).
    """
    base = classify_wind(mph)
    if base == RiskLevel.NO_TRAVEL:
        return base, None  # >= 55 mph is No Travel for any load
    if base == RiskLevel.SEVERE and load_lb > LOAD_NO_TRAVEL_LB:
        return RiskLevel.NO_TRAVEL, "Wind 45–54 mph with load over 30,000 lb → No Travel"
    if base == RiskLevel.HIGH and load_lb > LOAD_SEVERE_LB:
        return RiskLevel.SEVERE, "Wind 35–44 mph with load over 40,000 lb → Severe"
    return base, None


@dataclass(frozen=True)
class WeatherSample:
    wind_mph: float
    rain_in_hr: float
    snow_in_hr: float


@dataclass(frozen=True)
class RiskAssessment:
    wind: RiskLevel
    rain: RiskLevel
    snow: RiskLevel
    weather: RiskLevel  # highest of wind/rain/snow, before load rules
    load_adjusted_wind: RiskLevel
    overall: RiskLevel  # highest severity after load rules
    load_rule: str | None
    drivers: tuple[str, ...]  # condition(s) responsible for the overall level

    def as_dict(self) -> dict:
        return {
            "wind": self.wind.label,
            "rain": self.rain.label,
            "snow": self.snow.label,
            "weather": self.weather.label,
            "load_adjusted_wind": self.load_adjusted_wind.label,
            "overall": self.overall.label,
            "overall_score": int(self.overall),
            "load_rule": self.load_rule,
            "drivers": list(self.drivers),
        }


def assess(sample: WeatherSample, load_lb: float) -> RiskAssessment:
    """Classifies one checkpoint. Overall risk is the highest applicable severity."""
    wind = classify_wind(sample.wind_mph)
    rain = classify_rain(sample.rain_in_hr)
    snow = classify_snow(sample.snow_in_hr)
    adjusted_wind, load_rule = load_adjusted_wind_level(sample.wind_mph, load_lb)

    weather = max(wind, rain, snow)
    overall = max(adjusted_wind, rain, snow)
    drivers: tuple[str, ...] = ()
    if overall > RiskLevel.LOW:
        drivers = tuple(
            name for name, level in (("wind", adjusted_wind), ("rain", rain), ("snow", snow)) if level == overall
        )
    return RiskAssessment(
        wind=wind,
        rain=rain,
        snow=snow,
        weather=weather,
        load_adjusted_wind=adjusted_wind,
        overall=overall,
        load_rule=load_rule,
        drivers=drivers,
    )


def threshold_table() -> dict:
    """Band definitions for clients (legend / heatmap colouring), sourced from here only."""

    def bands(bounds, no_travel, no_travel_inclusive):
        return {
            "moderate": bounds[0],
            "high": bounds[1],
            "severe": bounds[2],
            "no_travel": no_travel,
            "no_travel_inclusive": no_travel_inclusive,
        }

    return {
        "wind_mph": bands(WIND_MPH_BOUNDS, WIND_NO_TRAVEL_MPH, True),
        "rain_in_hr": bands(RAIN_IN_HR_BOUNDS, RAIN_NO_TRAVEL_IN_HR, False),
        "snow_in_hr": bands(SNOW_IN_HR_BOUNDS, SNOW_NO_TRAVEL_IN_HR, False),
    }
