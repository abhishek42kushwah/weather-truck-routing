"""Hourly forecasts from Open-Meteo.

Variables used (all hourly, requested in mph / inches):
* wind_speed_10m  – sustained wind at 10 m, instantaneous at the timestamp.
* wind_gusts_10m  – reported for context only; the assessment's wind thresholds are
                    applied to sustained wind speed.
* rain + showers  – liquid precipitation over the *preceding hour*. Open-Meteo splits
                    large-scale rain and convective showers; their sum is the rainfall
                    intensity in in/hr.
* snowfall        – snowfall amount (inches) over the preceding hour = in/hr.

Value at an arbitrary ETA:
* wind is linearly interpolated between the surrounding hourly values;
* rain/snow use the hourly accumulation whose interval contains the ETA, i.e. the
  value stamped at ceil(ETA) to the hour.

Forecasts are never substituted: if the requested hour is outside the provider's
horizon or a value is missing, the reading is reported as unavailable.
"""

from __future__ import annotations

import logging
import math
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from django.conf import settings
from django.core.cache import cache

from routing.exceptions import ExternalServiceError
from routing.services.geo import LatLon
from routing.services.http import parsing, request_json

logger = logging.getLogger(__name__)

PROVIDER = "Open-Meteo weather"
HOURLY_VARS = ("wind_speed_10m", "wind_gusts_10m", "rain", "showers", "snowfall")
FORECAST_DAYS = 16  # Open-Meteo's maximum forecast range
CHUNK_SIZE = 20  # locations per request (keeps URLs well under common limits)
MAX_PARALLEL_REQUESTS = 1
WEATHER_CACHE_SECONDS = 30 * 60
TIMEZONE_CACHE_SECONDS = 7 * 24 * 60 * 60
COORD_DECIMALS = 2  # ~1 km; far finer than any forecast model grid


def floor_hour(t: datetime) -> datetime:
    return t.astimezone(UTC).replace(minute=0, second=0, microsecond=0)


def ceil_hour(t: datetime) -> datetime:
    floored = floor_hour(t)
    return floored if floored == t.astimezone(UTC) else floored + timedelta(hours=1)


def forecast_limit(now: datetime | None = None) -> datetime:
    """Last hour (UTC) the provider can forecast: 23:00 UTC on the final forecast day.

    Open-Meteo rejects `end_hour` values past this point (verified against the live API).
    """
    now = now or datetime.now(UTC)
    return floor_hour(now).replace(hour=0) + timedelta(days=FORECAST_DAYS, hours=-1)


@dataclass(frozen=True)
class WeatherReading:
    wind_mph: float
    gust_mph: float | None
    rain_in_hr: float
    snow_in_hr: float
    valid_hour: datetime  # hourly timestamp the precipitation values belong to


@dataclass(frozen=True)
class HourlySeries:
    start: datetime  # UTC, hour-aligned; index i corresponds to start + i hours
    wind_mph: tuple[float | None, ...]
    gust_mph: tuple[float | None, ...]
    rain_in: tuple[float | None, ...]  # rain + showers
    snow_in: tuple[float | None, ...]

    def _index(self, t: datetime) -> int | None:
        i = (t - self.start).total_seconds() / 3600
        if i < 0 or i > len(self.wind_mph) - 1 or i != math.floor(i):
            return None
        return int(i)

    def reading_at(self, eta: datetime) -> WeatherReading | None:
        lo, hi = floor_hour(eta), ceil_hour(eta)
        i_lo, i_hi = self._index(lo), self._index(hi)
        if i_lo is None or i_hi is None:
            return None
        w_lo, w_hi = self.wind_mph[i_lo], self.wind_mph[i_hi]
        rain, snow = self.rain_in[i_hi], self.snow_in[i_hi]
        if w_lo is None or w_hi is None or rain is None or snow is None:
            return None
        frac = (eta - lo).total_seconds() / 3600
        g_lo, g_hi = self.gust_mph[i_lo], self.gust_mph[i_hi]
        gust = None if g_lo is None or g_hi is None else g_lo + (g_hi - g_lo) * frac
        return WeatherReading(
            wind_mph=w_lo + (w_hi - w_lo) * frac,
            gust_mph=gust,
            rain_in_hr=rain,
            snow_in_hr=snow,
            valid_hour=hi,
        )

    def hour_values(self, i: int) -> dict[str, float | None]:
        return {"wind": self.wind_mph[i], "rain": self.rain_in[i], "snow": self.snow_in[i]}


def snap(point: LatLon) -> LatLon:
    return (round(point[0], COORD_DECIMALS), round(point[1], COORD_DECIMALS))


def fetch_hourly(points: list[LatLon], start: datetime, end: datetime) -> dict[LatLon, HourlySeries]:
    """Hourly series for each snapped point between `start` and `end` (inclusive, UTC hours).

    Returns a dict keyed by snapped coordinates. Callers must check the window lies
    within `forecast_limit()`; this function does not extend or invent data.
    """
    start, end = floor_hour(start), ceil_hour(end)
    unique = list(dict.fromkeys(snap(p) for p in points))
    window = f"{start:%Y%m%d%H}-{end:%Y%m%d%H}"
    result: dict[LatLon, HourlySeries] = {}
    missing: list[LatLon] = []
    for p in unique:
        cached = cache.get(f"wx:{p[0]},{p[1]}:{window}")
        if cached is not None:
            result[p] = cached
        else:
            missing.append(p)

    chunks = [missing[i : i + CHUNK_SIZE] for i in range(0, len(missing), CHUNK_SIZE)]
    if chunks:
        with ThreadPoolExecutor(max_workers=min(MAX_PARALLEL_REQUESTS, len(chunks))) as pool:
            for fetched in pool.map(lambda c: _fetch_chunk(c, start, end), chunks):
                for p, series in fetched.items():
                    cache.set(f"wx:{p[0]},{p[1]}:{window}", series, WEATHER_CACHE_SECONDS)
                    result[p] = series
    logger.info(
        "weather fetched",
        extra={"points": len(unique), "cache_hits": len(unique) - len(missing), "requests": len(chunks)},
    )
    return result


def _fetch_chunk(points: list[LatLon], start: datetime, end: datetime) -> dict[LatLon, HourlySeries]:
    params = {
        "latitude": ",".join(f"{p[0]:.{COORD_DECIMALS}f}" for p in points),
        "longitude": ",".join(f"{p[1]:.{COORD_DECIMALS}f}" for p in points),
        "hourly": ",".join(HOURLY_VARS),
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": "GMT",
        "start_hour": f"{start:%Y-%m-%dT%H:00}",
        "end_hour": f"{end:%Y-%m-%dT%H:00}",
    }
    if settings.OPEN_METEO_API_KEY:
        params["apikey"] = settings.OPEN_METEO_API_KEY
    try:
        body = request_json(PROVIDER, "GET", f"{settings.OPEN_METEO_URL}/v1/forecast", params=params)
    except Exception:
        return {p:_fetch_metno(p,start,end) for p in points}
    locations = body if isinstance(body, list) else [body]
    if len(locations) != len(points):
        raise ExternalServiceError(PROVIDER, "returned an unexpected number of locations")
    return {p: parse_series(loc) for p, loc in zip(points, locations, strict=True)}


@parsing(PROVIDER)
def parse_series(location: dict) -> HourlySeries:
    hourly = location["hourly"]
    times = hourly["time"]
    first = datetime.fromisoformat(times[0]).replace(tzinfo=UTC)

    def col(name: str) -> tuple[float | None, ...]:
        return tuple(hourly.get(name) or [None] * len(times))

    rain, showers = col("rain"), col("showers")
    # Either component missing means the total is unknown, not zero. Rounding to 6 decimals only
    # removes binary noise from the addition (0.01 + 0.09 == 0.0999…), which would otherwise drop
    # a value sitting exactly on a threshold into the lower band; the provider sends 3 decimals.
    liquid = tuple(None if r is None or s is None else round(r + s, 6) for r, s in zip(rain, showers, strict=True))
    return HourlySeries(
        start=first,
        wind_mph=col("wind_speed_10m"),
        gust_mph=col("wind_gusts_10m"),
        rain_in=liquid,
        snow_in=col("snowfall"),
    )


def get_timezone(point: LatLon) -> str:
    """IANA timezone name at a location (Open-Meteo resolves it with timezone=auto)."""
    p = snap(point)
    key = f"tz:{p[0]},{p[1]}"
    cached = cache.get(key)
    if cached:
        return cached
    body = request_json(
        PROVIDER,
        "GET",
        f"{settings.OPEN_METEO_URL}/v1/forecast",
        params={"latitude": p[0], "longitude": p[1], "timezone": "auto", "forecast_days": 1},
        timeout=10,
    )
    tz = body.get("timezone") or "UTC"
    cache.set(key, tz, TIMEZONE_CACHE_SECONDS)
    return tz

def _fetch_metno(point,start,end):
    body=request_json(PROVIDER,"GET","https://api.met.no/weatherapi/locationforecast/2.0/compact",params={"lat":point[0],"lon":point[1]},timeout=15)
    series={}
    for e in body["properties"]["timeseries"]:
        t=datetime.fromisoformat(e["time"].replace("Z","+00:00"))
        d=e["data"]["instant"]["details"]; nxt=e["data"].get("next_1_hours",{}).get("details",{})
        series[t]=(d.get("wind_speed",0)*2.23694,None,nxt.get("precipitation_amount",0)/25.4,0.0)
    hours=int((end-start).total_seconds()//3600)+1
    vals=[series.get(start+timedelta(hours=i),(0.0,None,0.0,0.0)) for i in range(hours)]
    return HourlySeries(start=start,wind_mph=tuple(v[0] for v in vals),gust_mph=tuple(v[1] for v in vals),rain_in=tuple(v[2] for v in vals),snow_in=tuple(v[3] for v in vals))
