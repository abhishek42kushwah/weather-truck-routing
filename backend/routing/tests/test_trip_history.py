import copy
import uuid
import zoneinfo
from datetime import UTC, datetime, timedelta

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from routing.models import TripAnalysis
from routing.services import routing, weather
from routing.services.trip_analysis import TripRequest, analyze_trip
from routing.tests.factories import DEPARTURE, NOW, series, straight_route

URL = "/api/trips/history/"
pytestmark = pytest.mark.django_db


@pytest.fixture
def client():
    cache.clear()
    return APIClient()


@pytest.fixture
def make_trip(monkeypatch):
    """Saves a trip produced by the real analysis pipeline from synthetic routes and weather."""

    def make(origin="Dallas, Texas", destination="Atlanta, Georgia", wind=5.0, load=20_000, created=None, routes=None):
        s = series(weather.floor_hour(DEPARTURE), hours=48, wind=wind if callable(wind) else lambda h: wind)
        monkeypatch.setattr(weather, "get_timezone", lambda p: "America/Chicago")
        monkeypatch.setattr(routing, "get_routes", lambda o, d: routes or [straight_route(100), straight_route(120)])
        monkeypatch.setattr(weather, "fetch_hourly", lambda points, a, b: {weather.snap(p): s for p in points})
        o, d = {"label": origin, "lat": 35.0, "lon": -100.0}, {"label": destination, "lat": 36.45, "lon": -100.0}
        local = (DEPARTURE - timedelta(hours=6)).replace(tzinfo=None)  # CST
        result = analyze_trip(TripRequest(o, d, local, load, 25), now=NOW)
        request = {
            "origin": o,
            "destination": d,
            "departure_local": local.strftime("%Y-%m-%dT%H:%M"),
            "load_lb": load,
            "interval_mi": 25,
        }
        trip = TripAnalysis.objects.create(request=request, result=result)
        if created:
            TripAnalysis.objects.filter(pk=trip.pk).update(created_at=created)
            trip.refresh_from_db()
        return trip

    return make


def history(client, trips, **filters):
    response = client.post(URL, {"trip_ids": [str(getattr(t, "id", t)) for t in trips], **filters}, format="json")
    assert response.status_code == 200, response.json()
    return response.json()["data"]


def ids(data):
    return [r["id"] for r in data["results"]]


def test_lists_a_summary_of_each_trip(client, make_trip):
    trip = make_trip(wind=30.0, load=42_000)
    data = history(client, [trip])
    assert data == {
        "count": 1,
        "page": 1,
        "pages": 1,
        "results": [
            {
                "id": str(trip.id),
                "created_at": trip.created_at.isoformat(),
                "origin": "Dallas, Texas",
                "destination": "Atlanta, Georgia",
                "origin_position": [35.0, -100.0],
                "destination_position": [36.45, -100.0],
                "departure_utc": trip.result["departure_utc"],
                "timezone": "America/Chicago",
                "load_lb": 42_000,
                "status": "recommended",
                "recommended_route": {"id": "A", "label": "Test route"},
                "risk_level": "Moderate",
            }
        ],
    }


def test_only_named_trips_are_returned_or_counted(client, make_trip):
    mine, someone_elses = make_trip(), make_trip(origin="Secret, Nevada")
    data = history(client, [mine])
    assert ids(data) == [str(mine.id)]
    assert data["count"] == 1
    assert history(client, [mine], search="Secret")["count"] == 0
    assert str(someone_elses.id) not in str(data)
    # There is no way to ask for everything.
    assert client.post(URL, {}, format="json").status_code == 400
    assert client.get(URL).status_code == 405


def test_empty_history_and_unknown_ids(client, make_trip):
    make_trip()
    empty = {"results": [], "count": 0, "page": 1, "pages": 1}
    assert history(client, []) == empty
    assert history(client, [uuid.uuid4()]) == empty


def test_pagination_covers_every_trip_once_even_with_equal_timestamps(client, make_trip):
    trips = [make_trip(created=NOW) for _ in range(7)]
    pages = [history(client, trips, page=p, page_size=3) for p in (1, 2, 3)]
    assert [len(p["results"]) for p in pages] == [3, 3, 1]
    assert {(p["count"], p["pages"]) for p in pages} == {(7, 3)}
    assert sorted(i for p in pages for i in ids(p)) == sorted(str(t.id) for t in trips)
    beyond = history(client, trips, page=99, page_size=3)
    assert beyond["page"] == 3 and ids(beyond) == ids(pages[2])


def test_sorting(client, make_trip):
    old, new = make_trip(created=NOW - timedelta(days=2)), make_trip(created=NOW)
    assert ids(history(client, [old, new])) == [str(new.id), str(old.id)]
    assert ids(history(client, [new, old], sort="oldest")) == [str(old.id), str(new.id)]


@pytest.mark.parametrize("term, found", [("dallas", 0), ("GEORGIA", 0), ("reno", 1), ("%", None), ("xyz", None)])
def test_search_matches_origin_or_destination(client, make_trip, term, found):
    trips = [make_trip(), make_trip(origin="Reno, Nevada", destination="Boise, Idaho")]
    expected = [] if found is None else [str(trips[found].id)]
    assert ids(history(client, trips, search=term)) == expected


def test_date_range_is_inclusive_and_uses_the_given_timezone(client, make_trip):
    # 03:00 UTC on the 28th is still the evening of the 27th in Chicago.
    trip = make_trip(created=datetime(2026, 12, 28, 3, 0, tzinfo=UTC))
    chicago = {"timezone": "America/Chicago"}
    assert history(client, [trip], analyzed_from="2026-12-28", analyzed_to="2026-12-28")["count"] == 1
    assert history(client, [trip], analyzed_from="2026-12-28", **chicago)["count"] == 0
    assert history(client, [trip], analyzed_from="2026-12-27", analyzed_to="2026-12-27", **chicago)["count"] == 1
    assert history(client, [trip], analyzed_to="2026-12-27")["count"] == 0


@pytest.mark.parametrize("name", ["Asia/Calcutta", "US/Central"])
def test_older_zone_names_sent_by_browsers_work_without_system_zone_files(client, name):
    """Chrome reports India as Asia/Calcutta; slim Linux images leave the older names out."""
    zoneinfo.reset_tzpath(to=())
    zoneinfo.ZoneInfo.clear_cache()
    try:
        assert history(client, [], timezone=name)["count"] == 0
    finally:
        zoneinfo.reset_tzpath()


def test_risk_and_route_filters(client, make_trip):
    low, moderate, unsafe = make_trip(), make_trip(wind=30.0), make_trip(wind=60.0)
    # Route B is faster here, so it is recommended.
    via_b = make_trip(wind=40.0, routes=[straight_route(120), straight_route(100)])
    trips = [low, moderate, unsafe, via_b]
    for risk, trip in (("Low", low), ("Moderate", moderate), ("no_safe_route", unsafe), ("High", via_b)):
        assert ids(history(client, trips, risk=risk)) == [str(trip.id)], risk
    assert history(client, trips, risk="insufficient_data")["count"] == 0
    assert ids(history(client, trips, recommended_route="B")) == [str(via_b.id)]
    assert history(client, trips, recommended_route="A", risk="High")["count"] == 0
    row = history(client, [unsafe])["results"][0]
    assert (row["status"], row["recommended_route"], row["risk_level"]) == ("no_safe_route", None, None)


@pytest.mark.parametrize(
    "filters, field",
    [
        ({"trip_ids": ["1 OR 1=1"]}, "trip_ids"),
        ({"trip_ids": [str(uuid.uuid4())] * 501}, "trip_ids"),
        ({"analyzed_from": "2026-13-01"}, "analyzed_from"),
        ({"analyzed_to": "9999-12-31"}, "analyzed_to"),
        ({"analyzed_from": "2026-12-02", "analyzed_to": "2026-12-01"}, "analyzed_to"),
        ({"timezone": "Mars/Olympus"}, "timezone"),
        ({"timezone": "../../etc/passwd"}, "timezone"),
        ({"risk": "Extreme"}, "risk"),
        ({"recommended_route": "Z"}, "recommended_route"),
        ({"sort": "load"}, "sort"),
        ({"page": 0}, "page"),
        ({"page_size": 1000}, "page_size"),
        ({"search": "x" * 101}, "search"),
    ],
)
def test_invalid_filters(client, filters, field):
    response = client.post(URL, {"trip_ids": [], **filters}, format="json")
    assert response.status_code == 400
    assert field in response.json()["error"]["details"]


def test_listing_takes_two_queries_and_skips_the_stored_routes(client, make_trip, django_assert_num_queries):
    trips = [make_trip() for _ in range(5)]
    with django_assert_num_queries(2) as captured:
        data = history(client, trips)
    # The column is only read through JSON functions, never selected whole.
    assert ', "routing_tripanalysis"."result"' not in captured[1]["sql"]
    assert "checkpoints" not in str(data) and "segments" not in str(data)


def test_reopening_a_trip_returns_the_original_and_changes_nothing(client, make_trip, monkeypatch):
    trip = make_trip(wind=47.0, load=25_000, created=NOW - timedelta(days=30))
    saved = copy.deepcopy((trip.request, trip.result))

    def forbidden(*args, **kwargs):
        raise AssertionError("a saved analysis must not be recalculated or refetched")

    # Different rules, weather and routes from now on.
    for target in (
        "routing.services.weather.fetch_hourly",
        "routing.services.routing.get_routes",
        "routing.services.trip_analysis.evaluate",
        "routing.services.trip_analysis.recommend",
        "routing.services.http.request_json",
    ):
        monkeypatch.setattr(target, forbidden)
    history(client, [trip])
    data = client.get(f"/api/trips/{trip.id}/").json()["data"]
    assert data == {"id": str(trip.id), "created_at": trip.created_at.isoformat(), "request": saved[0], **saved[1]}
    assert data["routes"][0]["checkpoints"][0]["weather"]["wind_mph"] == 47.0
    trip.refresh_from_db()
    assert (trip.request, trip.result) == saved


def test_unknown_trip_detail_is_404(client):
    response = client.get(f"/api/trips/{uuid.uuid4()}/")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"
