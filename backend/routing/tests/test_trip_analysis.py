from dataclasses import replace
from datetime import timedelta

import pytest

from routing.services import routing, weather
from routing.services.heatmap import build_heatmap
from routing.services.trip_analysis import InvalidTripError, TripRequest, analyze_trip
from routing.tests.factories import DEPARTURE, NOW, series, straight_route

ORIGIN = {"label": "Origin", "lat": 35.0, "lon": -100.0}
DEST = {"label": "Dest", "lat": 36.45, "lon": -100.0}


def request(departure=DEPARTURE, load=20_000, interval=25):
    # Origin is in UTC for these tests, so local wall-clock == UTC.
    return TripRequest(ORIGIN, DEST, departure.replace(tzinfo=None), load, interval)


@pytest.fixture
def fake_providers(monkeypatch):
    state = {"routes": [straight_route(100, (50,))], "wind": lambda h: 5.0, "fetched": []}
    monkeypatch.setattr(weather, "get_timezone", lambda p: "UTC")
    monkeypatch.setattr(routing, "get_routes", lambda o, d: state["routes"])

    def fake_fetch(points, start, end):
        state["fetched"].append((start, end))
        s = series(weather.floor_hour(start), hours=48, wind=state["wind"])
        return {weather.snap(p): s for p in points}

    monkeypatch.setattr(weather, "fetch_hourly", fake_fetch)
    return state


def test_weather_is_sampled_at_checkpoint_eta(fake_providers):
    # 50 mph: checkpoint at 75 mi is reached 1.5 h after a 14:00 departure.
    # Wind is calm except during 15:00-16:00, so only checkpoints reached in that hour see it.
    fake_providers["wind"] = lambda h: 40.0 if h in (1, 2) else 5.0
    result = analyze_trip(request(), now=NOW)
    checkpoints = {round(cp["distance_mi"]): cp for cp in result["routes"][0]["checkpoints"]}
    assert checkpoints[0]["risk"]["overall"] == "Low"
    assert checkpoints[75]["eta_utc"] == (DEPARTURE + timedelta(hours=1.5)).isoformat()
    assert checkpoints[75]["risk"]["wind"] == "High"
    assert checkpoints[100]["risk"]["overall"] == "High"  # 16:00 exactly -> 40 mph sample


def test_load_rule_applied_end_to_end(fake_providers):
    fake_providers["wind"] = lambda h: 50.0
    light = analyze_trip(request(load=30_000), now=NOW)
    heavy = analyze_trip(request(load=30_001), now=NOW)
    assert light["routes"][0]["risk"]["status"] == "ok"
    assert light["routes"][0]["risk"]["miles"]["Severe"] == pytest.approx(100, abs=0.01)
    assert heavy["routes"][0]["risk"]["status"] == "no_travel"
    assert heavy["recommendation"]["status"] == "no_safe_route"


@pytest.mark.parametrize(
    "sources, label",
    [
        (["Open-Meteo"], "Open-Meteo"),
        (["MET Norway"], "MET Norway"),
        (["MET Norway", "Open-Meteo"], "Open-Meteo and MET Norway"),
    ],
)
def test_result_names_the_provider_that_supplied_the_weather(fake_providers, monkeypatch, sources, label):
    def fetch(points, start, end):
        s = series(weather.floor_hour(start), hours=72)
        return {weather.snap(p): replace(s, source=sources[i % len(sources)]) for i, p in enumerate(points)}

    monkeypatch.setattr(weather, "fetch_hourly", fetch)
    result = analyze_trip(request(), now=NOW)
    assert result["forecast"]["provider"] == label
    assert build_heatmap(result, now=NOW)["provider"] == label


def test_fewer_than_three_routes_is_reported(fake_providers):
    result = analyze_trip(request(), now=NOW)
    assert len(result["routes"]) == 1
    assert "only 1 distinct truck route" in result["notices"][0]


def test_route_payload_shape(fake_providers):
    fake_providers["routes"] = [straight_route(100), straight_route(120, source="alternate")]
    result = analyze_trip(request(interval=50), now=NOW)
    a, b = result["routes"]
    assert (a["id"], b["id"]) == ("A", "B")
    assert a["checkpoint_count"] == 3  # 0, 50, 100
    assert sum(a["risk"]["miles"].values()) == pytest.approx(100, abs=0.05)
    assert result["recommendation"]["route_id"] == "A"
    assert a["rank"] == 1 and b["rank"] == 2
    assert all(seg["coords"] for seg in a["segments"])


def test_weather_window_starts_at_departure(fake_providers):
    analyze_trip(request(), now=NOW)
    start, end = fake_providers["fetched"][0]
    assert start == DEPARTURE
    assert end == DEPARTURE + timedelta(hours=2)


def test_past_departure_rejected(fake_providers):
    with pytest.raises(InvalidTripError):
        analyze_trip(request(departure=NOW - timedelta(hours=1)), now=NOW)


def test_departure_beyond_forecast_rejected(fake_providers):
    with pytest.raises(InvalidTripError):
        analyze_trip(request(departure=NOW + timedelta(days=16)), now=NOW)


def test_checkpoints_beyond_horizon_are_unavailable(fake_providers, monkeypatch):
    monkeypatch.setattr(weather, "forecast_limit", lambda now=None: DEPARTURE + timedelta(hours=1))
    result = analyze_trip(request(), now=NOW)
    route = result["routes"][0]
    unavailable = [cp for cp in route["checkpoints"] if cp["status"] == "unavailable"]
    assert unavailable and all(cp["unavailable_reason"] == "beyond_forecast_horizon" for cp in unavailable)
    assert all(cp["weather"] is None and cp["risk"] is None for cp in unavailable)
    assert route["risk"]["status"] == "incomplete"
    assert result["recommendation"]["status"] == "insufficient_data"


def test_departure_converted_from_origin_local_time(fake_providers, monkeypatch):
    monkeypatch.setattr(weather, "get_timezone", lambda p: "America/Chicago")
    local = (NOW + timedelta(hours=10)).replace(tzinfo=None)  # 22:00 wall clock in Chicago
    result = analyze_trip(TripRequest(ORIGIN, DEST, local, 1000, 25), now=NOW)
    assert result["timezone"] == "America/Chicago"
    assert result["departure_utc"] == (NOW + timedelta(hours=16)).isoformat()  # CST = UTC-6
