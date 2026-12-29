"""Search, filter and page through saved analyses. Reads stored results; never recalculates them.

The app has no accounts: a trip's unguessable id is what grants access to it. So the caller names
the trips it knows, and nothing outside that list is ever returned or counted.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from django.core.paginator import Paginator
from django.db.models import F, Q, QuerySet

from routing.models import TripAnalysis
from routing.risk.engine import RiskLevel
from routing.services.recommendation import RecommendationStatus
from routing.services.trip_analysis import ROUTE_IDS

# A recommended route never contains No Travel, so that level can't be a trip's overall risk.
RISK_LEVELS = [level.label for level in RiskLevel if level != RiskLevel.NO_TRAVEL]
RISK_FILTERS = [*RISK_LEVELS, RecommendationStatus.NO_SAFE_ROUTE, RecommendationStatus.INSUFFICIENT_DATA]
SORTS = {"newest": ("-created_at", "-id"), "oldest": ("created_at", "id")}  # id makes ties stable


def search_history(
    *,
    trip_ids: list[UUID],
    search: str = "",
    analyzed_from: date | None = None,
    analyzed_to: date | None = None,
    timezone: str = "UTC",
    risk: str = "",
    recommended_route: str = "",
    sort: str = "newest",
    page: int = 1,
    page_size: int = 10,
) -> dict:
    trips = TripAnalysis.objects.filter(pk__in=trip_ids)
    if search:
        trips = trips.filter(
            Q(request__origin__label__icontains=search) | Q(request__destination__label__icontains=search)
        )
    tz = ZoneInfo(timezone)
    if analyzed_from:
        trips = trips.filter(created_at__gte=datetime.combine(analyzed_from, time.min, tz))
    if analyzed_to:
        trips = trips.filter(created_at__lt=datetime.combine(analyzed_to + timedelta(days=1), time.min, tz))
    if risk:
        trips = _with_risk(trips, risk)
    if recommended_route:
        trips = trips.filter(result__recommendation__route_id=recommended_route)

    # Only these fields: a stored result also holds every route's geometry and checkpoints.
    rows = trips.order_by(*SORTS[sort]).values(
        "id",
        "created_at",
        "request",
        zone=F("result__timezone"),
        departure=F("result__departure_utc"),
        status=F("result__recommendation__status"),
        route_id=F("result__recommendation__route_id"),
        **{f"label_{r}": F(f"result__routes__{i}__label") for i, r in enumerate(ROUTE_IDS)},
        **{f"level_{r}": F(f"result__routes__{i}__risk__max_level") for i, r in enumerate(ROUTE_IDS)},
    )
    current = Paginator(rows, page_size).get_page(page)  # a page past the end becomes the last page
    return {
        "results": [_summary(row) for row in current],
        "count": current.paginator.count,
        "page": current.number,
        "pages": current.paginator.num_pages,
    }


def _with_risk(trips: QuerySet, risk: str) -> QuerySet:
    if risk not in RISK_LEVELS:
        return trips.filter(result__recommendation__status=risk)
    match = Q()
    for i, route_id in enumerate(ROUTE_IDS):  # analyze_trip stores routes in this order
        match |= Q(
            **{"result__recommendation__route_id": route_id, f"result__routes__{i}__risk__max_level": risk},
        )
    return trips.filter(match)


def _summary(row: dict) -> dict:
    request, route_id = row["request"], row["route_id"]
    recommended = route_id in ROUTE_IDS if route_id else False
    return {
        "id": str(row["id"]),
        "created_at": row["created_at"].isoformat(),
        "origin": request["origin"]["label"],
        "destination": request["destination"]["label"],
        "origin_position": [request["origin"]["lat"], request["origin"]["lon"]],
        "destination_position": [request["destination"]["lat"], request["destination"]["lon"]],
        "departure_utc": row["departure"],
        "timezone": row["zone"],
        "load_lb": request["load_lb"],
        "status": row["status"],
        "recommended_route": {"id": route_id, "label": row[f"label_{route_id}"]} if recommended else None,
        # The worst level on the recommended route, as saved. None when no route was recommended.
        "risk_level": row[f"level_{route_id}"] if recommended else None,
    }
