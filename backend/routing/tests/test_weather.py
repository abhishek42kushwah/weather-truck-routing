from datetime import UTC, datetime, timedelta

import pytest

from routing.risk.engine import classify_rain
from routing.services import weather
from routing.services.weather import ceil_hour, floor_hour, forecast_limit, parse_series
from routing.tests.factories import series

START = datetime(2026, 12, 28, 0, 0, tzinfo=UTC)


def test_wind_is_interpolated_between_hours():
    s = series(START, wind=lambda h: 10.0 * h)
    reading = s.reading_at(START + timedelta(hours=2, minutes=30))
    assert reading.wind_mph == pytest.approx(25.0)


def test_precipitation_uses_hour_interval_containing_eta():
    # Value stamped 03:00 is the accumulation 02:00-03:00.
    s = series(START, rain=lambda h: h / 100)
    reading = s.reading_at(START + timedelta(hours=2, minutes=10))
    assert reading.rain_in_hr == pytest.approx(0.03)
    assert reading.valid_hour == START + timedelta(hours=3)


def test_exact_hour_uses_that_hour():
    s = series(START, wind=lambda h: h, snow=lambda h: h / 10)
    reading = s.reading_at(START + timedelta(hours=4))
    assert reading.wind_mph == 4
    assert reading.snow_in_hr == pytest.approx(0.4)


def test_outside_series_is_unavailable_not_substituted():
    s = series(START, hours=5)
    assert s.reading_at(START - timedelta(minutes=1)) is None
    assert s.reading_at(START + timedelta(hours=4, minutes=1)) is None


def test_missing_values_are_unavailable():
    s = series(START, rain=lambda h: None if h == 3 else 0.0)
    assert s.reading_at(START + timedelta(hours=2, minutes=30)) is None
    assert s.reading_at(START + timedelta(hours=3, minutes=30)) is not None


def test_parse_series_sums_rain_and_showers():
    loc = {
        "hourly": {
            "time": ["2026-12-28T00:00", "2026-12-28T01:00"],
            "wind_speed_10m": [5.0, 6.0],
            "wind_gusts_10m": [9.0, 10.0],
            "rain": [0.05, None],
            "showers": [0.06, None],
            "snowfall": [0.0, 0.2],
        }
    }
    s = parse_series(loc)
    assert s.start == START
    assert s.rain_in[0] == pytest.approx(0.11)
    assert s.rain_in[1] is None


def _liquid(rain, showers):
    hourly = {"time": ["2026-12-28T00:00"], "rain": [rain], "showers": [showers]}
    return parse_series({"hourly": hourly}).rain_in[0]


@pytest.mark.parametrize("total, level", [(100, "Moderate"), (250, "High"), (500, "Severe"), (1000, "Severe")])
def test_rain_sum_on_a_threshold_is_not_shifted_by_float_noise(total, level):
    for part in range(total + 1):
        value = _liquid(part / 1000, (total - part) / 1000)
        assert classify_rain(value).label == level


def test_partially_missing_rain_is_unknown_not_zero():
    assert _liquid(None, 0.0) is None
    assert _liquid(0.0, None) is None


def test_hour_rounding_helpers():
    t = datetime(2026, 1, 1, 5, 20, tzinfo=UTC)
    assert floor_hour(t).hour == 5
    assert ceil_hour(t).hour == 6
    assert ceil_hour(floor_hour(t)) == floor_hour(t)


def test_forecast_limit_is_within_provider_range():
    now = datetime(2026, 12, 28, 15, 30, tzinfo=UTC)
    assert forecast_limit(now) == datetime(2027, 1, 12, 23, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    "point, zone",
    [
        ((41.88, -87.63), "America/Chicago"),
        ((39.74, -104.99), "America/Denver"),
        ((33.45, -112.07), "America/Phoenix"),  # no daylight saving time
        ((47.61, -122.33), "America/Los_Angeles"),
        ((23.26, 77.41), "Asia/Kolkata"),
    ],
)
def test_timezone_is_resolved_without_the_forecast_provider(monkeypatch, point, zone):
    def offline(*args, **kwargs):
        raise AssertionError("no request expected")

    monkeypatch.setattr(weather, "request_json", offline)
    assert weather.get_timezone(point) == zone
