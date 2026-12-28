import pytest

from routing.risk.engine import (
    RiskLevel,
    WeatherSample,
    assess,
    classify_rain,
    classify_snow,
    classify_wind,
    load_adjusted_wind_level,
)

L, M, H, S, NT = (
    RiskLevel.LOW,
    RiskLevel.MODERATE,
    RiskLevel.HIGH,
    RiskLevel.SEVERE,
    RiskLevel.NO_TRAVEL,
)


@pytest.mark.parametrize(
    "mph, expected",
    [
        (0, L),
        (24.99, L),
        (25, M),
        (34, M),
        (34.99, M),
        (35, H),
        (44.99, H),
        (45, S),
        (54.99, S),
        (55, NT),
        (80, NT),
    ],
)
def test_wind_thresholds(mph, expected):
    assert classify_wind(mph) == expected


@pytest.mark.parametrize(
    "inches, expected",
    [
        (0, L),
        (0.09, L),
        (0.0999, L),
        (0.10, M),
        (0.2499, M),
        (0.25, H),
        (0.4999, H),
        (0.50, S),
        (1.00, S),  # No Travel is strictly > 1.00
        (1.0001, NT),
        (1.5, NT),
    ],
)
def test_rain_thresholds(inches, expected):
    assert classify_rain(inches) == expected


@pytest.mark.parametrize(
    "inches, expected",
    [
        (0, L),
        (0.49, L),
        (0.50, M),
        (0.99, M),
        (1.00, H),
        (1.99, H),
        (2.00, S),
        (3.00, S),  # No Travel is strictly > 3.0
        (3.0001, NT),
        (4, NT),
    ],
)
def test_snow_thresholds(inches, expected):
    assert classify_snow(inches) == expected


@pytest.mark.parametrize(
    "mph, load, expected, rule_applied",
    [
        # >= 55 mph: No Travel for any load
        (55, 0, NT, False),
        (55, 1_000, NT, False),
        (60, 80_000, NT, False),
        # 45-54 mph: No Travel only above 30,000 lb
        (45, 30_000, S, False),
        (45, 30_001, NT, True),
        (54.99, 30_001, NT, True),
        (50, 10_000, S, False),
        # 35-44 mph: Severe only above 40,000 lb
        (35, 40_000, H, False),
        (35, 40_001, S, True),
        (44.99, 40_001, S, True),
        (40, 30_001, H, False),  # the 30,000 lb rule applies only to 45-54 mph
        # Below 35 mph, load never changes the level
        (34.99, 80_000, M, False),
        (10, 80_000, L, False),
    ],
)
def test_load_rules(mph, load, expected, rule_applied):
    level, rule = load_adjusted_wind_level(mph, load)
    assert level == expected
    assert (rule is not None) is rule_applied


def test_overall_is_highest_severity_across_conditions():
    result = assess(WeatherSample(wind_mph=26, rain_in_hr=0.3, snow_in_hr=0.0), load_lb=10_000)
    assert (result.wind, result.rain, result.snow) == (M, H, L)
    assert result.overall == H
    assert result.drivers == ("rain",)


def test_load_rule_raises_overall_but_not_weather_only_level():
    result = assess(WeatherSample(wind_mph=46, rain_in_hr=0, snow_in_hr=0), load_lb=35_000)
    assert result.weather == S
    assert result.load_adjusted_wind == NT
    assert result.overall == NT
    assert result.load_rule is not None


def test_ties_report_every_driver():
    result = assess(WeatherSample(wind_mph=36, rain_in_hr=0.3, snow_in_hr=1.2), load_lb=0)
    assert result.overall == H
    assert set(result.drivers) == {"wind", "rain", "snow"}


def test_calm_weather_has_no_drivers():
    result = assess(WeatherSample(wind_mph=5, rain_in_hr=0, snow_in_hr=0), load_lb=80_000)
    assert result.overall == L
    assert result.drivers == ()


def test_severity_ordering():
    assert L < M < H < S < NT
    assert [lvl.label for lvl in RiskLevel] == ["Low", "Moderate", "High", "Severe", "No Travel"]
