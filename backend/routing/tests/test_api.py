import uuid
from datetime import datetime, timedelta
from unittest import mock

import pytest
import requests
from django.core.cache import cache
from rest_framework.test import APIClient

from routing.exceptions import ExternalServiceError
from routing.models import TripAnalysis
from routing.services import routing
from routing.services.http import get_session, request_json

ANALYZE_URL = "/api/trips/analyze/"


@pytest.fixture
def client():
    cache.clear()
    return APIClient()


def payload(**overrides):
    body = {
        "origin": {"label": "Chicago, IL", "lat": 41.88, "lon": -87.63},
        "destination": {"label": "Denver, CO", "lat": 39.74, "lon": -104.99},
        "departure_local": (datetime.now() + timedelta(hours=4)).strftime("%Y-%m-%dT%H:%M"),
        "load_lb": 35000,
        "interval_mi": 25,
    }
    body.update(overrides)
    return body


def test_health(client):
    response = client.get("/api/health/")
    assert response.status_code == 200
    assert response.json() == {"data": {"status": "ok"}}


@pytest.mark.parametrize(
    "overrides, field",
    [
        ({"load_lb": 0}, "load_lb"),
        ({"load_lb": -5}, "load_lb"),
        ({"load_lb": "heavy"}, "load_lb"),
        ({"interval_mi": 30}, "interval_mi"),
        ({"departure_local": "tomorrow"}, "departure_local"),
        ({"departure_local": "2027-01-01T10:00:00+05:00"}, "departure_local"),
        ({"origin": {"label": "x", "lat": 95, "lon": 0}}, "origin"),
        ({"destination": {"label": "Chicago, IL", "lat": 41.88, "lon": -87.63}}, "destination"),
    ],
)
@pytest.mark.django_db
def test_analyze_validation(client, overrides, field):
    response = client.post(ANALYZE_URL, payload(**overrides), format="json")
    assert response.status_code == 400
    error = response.json()["error"]
    assert error["code"] == "validation_error"
    assert field in error["details"]


@pytest.mark.django_db
def test_missing_fields(client):
    response = client.post(ANALYZE_URL, {}, format="json")
    assert response.status_code == 400
    assert {"origin", "destination", "departure_local", "load_lb"} <= set(response.json()["error"]["details"])


@pytest.mark.django_db
def test_upstream_failure_returns_502_envelope(client, monkeypatch):
    def boom(req):
        raise ExternalServiceError("Valhalla routing", "request timed out")

    monkeypatch.setattr("routing.views.analyze_trip", boom)
    response = client.post(ANALYZE_URL, payload(), format="json")
    assert response.status_code == 502
    error = response.json()["error"]
    assert error["code"] == "upstream_unavailable"
    assert error["details"]["provider"] == "Valhalla routing"
    assert TripAnalysis.objects.count() == 0


@pytest.mark.django_db
def test_successful_analysis_is_persisted_and_retrievable(client, monkeypatch):
    monkeypatch.setattr("routing.views.analyze_trip", lambda req: {"routes": [], "recommendation": {}})
    created = client.post(ANALYZE_URL, payload(), format="json")
    assert created.status_code == 201
    data = created.json()["data"]
    assert data["request"]["load_lb"] == 35000
    fetched = client.get(f"/api/trips/{data['id']}/")
    assert fetched.status_code == 200
    assert fetched.json()["data"]["id"] == data["id"]


@pytest.mark.django_db
def test_unknown_trip_returns_404(client):
    response = client.get(f"/api/trips/{uuid.uuid4()}/heatmap/")
    assert response.status_code == 404
    assert "error" in response.json()


def test_geocode_requires_three_characters(client):
    response = client.get("/api/geocode/", {"q": "ab"})
    assert response.status_code == 400


def test_geocode_failure_is_a_502_after_asking_only_photon(client):
    """The browser's backup place search starts on this status."""
    error = ExternalServiceError("Photon geocoding", "service unreachable")
    with mock.patch("routing.services.geocoding.request_json", side_effect=error) as request:
        response = client.get("/api/geocode/", {"q": "unreachable place"})
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "upstream_unavailable"
    assert request.call_count == 1


def test_request_json_maps_timeout_to_external_error():
    with mock.patch("routing.services.http.get_session") as session:
        session.return_value.request.side_effect = requests.Timeout()
        with pytest.raises(ExternalServiceError) as excinfo:
            request_json("Open-Meteo weather", "GET", "https://example.invalid")
    assert "timed out" in str(excinfo.value)


def test_unreachable_provider_does_not_log_api_key(caplog):
    with mock.patch("routing.services.http.get_session") as session:
        session.return_value.request.side_effect = requests.ConnectionError("url: /v1/forecast?apikey=SECRET")
        with pytest.raises(ExternalServiceError):
            request_json("Open-Meteo weather", "GET", "https://example.invalid")
    assert caplog.records
    assert all("SECRET" not in str(vars(r).get("error")) for r in caplog.records)


def test_retry_after_header_cannot_stall_a_request():
    retries = get_session().get_adapter("https://example.invalid").max_retries
    assert retries.respect_retry_after_header is False


@pytest.mark.parametrize("body", [{}, {"trip": None}, {"trip": {"legs": [{}]}}])
def test_malformed_routing_response_is_an_upstream_error(monkeypatch, body):
    cache.clear()
    monkeypatch.setattr(routing, "request_json", lambda *a, **k: body)
    with pytest.raises(ExternalServiceError):
        routing.get_routes((35.0, -100.0), (35.1, -100.0))


def test_valhalla_no_path_maps_to_no_route(monkeypatch):
    def fake_request_json(*args, **kwargs):
        raise ExternalServiceError(
            routing.PROVIDER,
            "returned HTTP 400",
            details={"status": 400, "body": {"error_code": 442, "error": "No path could be found for input"}},
        )

    monkeypatch.setattr(routing, "request_json", fake_request_json)
    with pytest.raises(routing.NoRouteFoundError):
        routing.get_routes((0.0, 0.0), (1.0, 1.0))


def test_valhalla_distance_limit_message_is_written_for_drivers(monkeypatch):
    def fake_request_json(*args, **kwargs):
        raise ExternalServiceError(
            routing.PROVIDER,
            "returned HTTP 400",
            details={
                "status": 400,
                "body": {"error_code": 154, "error": "Path distance exceeds the max distance limit"},
            },
        )

    monkeypatch.setattr(routing, "request_json", fake_request_json)
    with pytest.raises(routing.NoRouteFoundError, match=r"about 2,7\d\d miles") as excinfo:
        routing.get_routes((47.6, -122.3), (25.8, -80.2))
    assert "VALHALLA" not in excinfo.value.message.upper()


def test_variant_failure_keeps_existing_routes(monkeypatch):
    cache.clear()
    calls = {"n": 0}

    def fake_request(origin, destination, *, alternates, costing_options, exclude=None):
        calls["n"] += 1
        if costing_options or exclude:
            raise ExternalServiceError(routing.PROVIDER, "service unreachable")
        return [_valhalla_trip()]

    monkeypatch.setattr(routing, "_request", fake_request)
    routes = routing.get_routes((35.0, -100.0), (35.1, -100.0))
    assert len(routes) == 1
    per_attempt = 1 + len(routing.VARIANTS) + 1  # primary, variants, alternate corridor
    assert calls["n"] == per_attempt
    routing.get_routes((35.0, -100.0), (35.1, -100.0))
    assert calls["n"] == 2 * per_attempt  # a list cut short by a provider failure is not cached


def _valhalla_trip():
    from routing.tests.test_routing import encode

    shape = [(35.0, -100.0), (35.05, -100.0), (35.1, -100.0)]
    return {
        "summary": {"length": 6.9, "time": 600},
        "legs": [
            {
                "shape": encode(shape),
                "maneuvers": [
                    {
                        "begin_shape_index": 0,
                        "end_shape_index": 2,
                        "length": 6.9,
                        "time": 600,
                        "street_names": ["US 83"],
                    },
                    {"begin_shape_index": 2, "end_shape_index": 2, "length": 0, "time": 0},
                ],
            }
        ],
    }
