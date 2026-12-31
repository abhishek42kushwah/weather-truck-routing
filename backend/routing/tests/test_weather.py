from datetime import UTC, datetime, timedelta

import pytest
from django.core.cache import cache

from routing.exceptions import ExternalServiceError
from routing.risk.engine import classify_rain
from routing.services import weather
from routing.services.weather import ceil_hour, floor_hour, forecast_limit, parse_series
from routing.tests.factories import series

START = datetime(2026, 12, 28, 0, 0, tzinfo=UTC)
HOUR = timedelta(hours=1)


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


def metno(hours):
    """A MET Norway body from (wind m/s, mm in the next hour, symbol) per hour; mm None = no hourly value."""
    timeseries = []
    for i, (wind, amount, symbol) in enumerate(hours):
        data = {"instant": {"details": {"wind_speed": wind}}}
        if amount is not None:
            data["next_1_hours"] = {"summary": {"symbol_code": symbol}, "details": {"precipitation_amount": amount}}
        timeseries.append({"time": f"{START + timedelta(hours=i):%Y-%m-%dT%H:%M:%SZ}", "data": data})
    return {"properties": {"timeseries": timeseries}}


def test_fallback_converts_units_and_stamps_precipitation_after_its_hour():
    s = weather.parse_metno(metno([(10, 2.54, "rain"), (20, 0, "cloudy"), (5, 0, "fair_day")]), START, START + 2 * HOUR)
    assert s.wind_mph == pytest.approx((22.3694, 44.7388, 11.1847))
    assert s.rain_in[1:] == pytest.approx((0.1, 0.0))
    assert s.snow_in[1:] == (0.0, 0.0)


def test_fallback_never_reports_missing_hours_as_calm_and_dry():
    s = weather.parse_metno(metno([(10, 0, "cloudy"), (10, None, "")]), START, START + 5 * HOUR)
    assert s.wind_mph[2:] == (None,) * 4
    assert s.rain_in[0] is None and s.rain_in[2:] == (None,) * 4
    assert s.snow_in[2:] == (None,) * 4
    assert s.reading_at(START + 3 * HOUR) is None


@pytest.mark.parametrize("symbol", ["heavysnow", "lightsnowshowers_day", "sleet", ""])
def test_fallback_snowfall_is_unavailable_not_zero(symbol):
    s = weather.parse_metno(metno([(10, 3.0, symbol), (10, 0, "cloudy")]), START, START + HOUR)
    assert (s.rain_in[1], s.snow_in[1]) == (None, None)
    assert s.reading_at(START + timedelta(minutes=30)) is None


def test_fallback_is_used_only_when_open_meteo_fails(monkeypatch):
    cache.clear()
    calls = []

    def request(provider, *args, **kwargs):
        calls.append(provider)
        if provider == weather.PROVIDER:
            raise ExternalServiceError(provider, "rate limit reached")
        return metno([(10, 0, "cloudy")] * 4)

    monkeypatch.setattr(weather, "request_json", request)
    result = weather.fetch_hourly([(40.0, -100.0)], START, START + 2 * HOUR)
    assert result[(40.0, -100.0)].source == "MET Norway"
    weather.fetch_hourly([(41.0, -100.0)], START, START + 2 * HOUR)
    cache.clear()
    # The second lookup doesn't wait for Open-Meteo to fail again.
    assert calls == [weather.PROVIDER, weather.METNO_PROVIDER, weather.METNO_PROVIDER]
    assert result[(40.0, -100.0)].wind_mph[1] == pytest.approx(22.3694)
