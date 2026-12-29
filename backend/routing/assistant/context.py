"""Turns a saved analysis into the compact facts the assistant may talk about.

Read-only: every classification, ranking and reason is copied from the stored result of the risk
and recommendation engines. Nothing is re-derived except lookups (e.g. which checkpoint has the
strongest wind), which are done here so the model doesn't have to search or calculate.
"""

from __future__ import annotations

import json
from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from routing.models import TripAnalysis

MAX_CHECKPOINTS_PER_ROUTE = 40
MAX_LABEL_CHARS = 120
NO_FORECAST = "NO FORECAST"

CHECKPOINT_COLUMNS = (
    "checkpoint",
    "mile",
    "eta",
    "lat",
    "lon",
    "wind_mph",
    "gust_mph",
    "rain_in_hr",
    "snow_in_hr",
    "wind_risk",
    "rain_risk",
    "snow_risk",
    "overall_risk_with_load",
)


def build_trip_context(analysis: TripAnalysis) -> dict:
    result, request = analysis.result, analysis.request
    clock = _clock(result["timezone"])
    rec = result["recommendation"]
    return {
        "trip": {
            "origin": _label(request["origin"]["label"]),
            "destination": _label(request["destination"]["label"]),
            "departure": clock(result["departure_utc"]),
            "times_shown_in": result["timezone"],
            "truck_load_lb": request["load_lb"],
            "checkpoint_interval_mi": request["interval_mi"],
        },
        "forecast": {
            "provider": result["forecast"]["provider"],
            "retrieved": clock(result["forecast"]["generated_at"]),
            "covers_arrivals_until": clock(result["forecast"]["horizon_end_utc"]),
        },
        "recommendation": {
            "status": rec["status"],
            "recommended_route": rec["route_id"],
            "message": rec["message"],
            "reasons": rec["reasons"],
            "eligible_routes_best_first": rec["ranking"],
            "excluded_routes": rec["excluded"],
        },
        "notices": result["notices"],
        "checkpoint_columns": CHECKPOINT_COLUMNS,
        "routes": [_route(r, clock) for r in result["routes"]],
    }


def render(context: dict) -> str:
    """JSON with `<` escaped, so no label can close the surrounding tag."""
    return json.dumps(context, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")


def _route(route: dict, clock) -> dict:
    risk, checkpoints = route["risk"], route["checkpoints"]
    listed = _select(checkpoints)
    worst = risk["max_level"]
    return {
        "id": route["id"],
        "label": route["label"],
        "main_roads": [_label(r) for r in route["major_roads"]],
        "distance_mi": route["distance_mi"],
        "drive_time": _duration(route["duration_s"]),
        "arrival": clock(route["arrival_utc"]),
        "status": risk["status"],
        "miles_by_risk": risk["miles"],
        "miles_without_forecast": risk["unavailable_miles"],
        "average_risk_0_to_4": risk["average_risk"],
        "highest_risk": {
            "level": worst,
            # When everything is Low there is nothing to single out.
            "checkpoints": [c["index"] for c in checkpoints if c["risk"] and c["risk"]["overall"] == worst != "Low"],
        },
        "checkpoints_without_forecast": risk["unavailable_checkpoints"],
        "checkpoints_raised_by_load": [
            {
                "checkpoint": c["index"],
                "weather_only": c["risk"]["weather"],
                "with_load": c["risk"]["overall"],
                "rule": c["risk"]["load_rule"],
            }
            for c in checkpoints
            if c["risk"] and c["risk"]["load_rule"]
        ],
        "strongest_values": {key: _peak(checkpoints, key) for key in ("wind_mph", "rain_in_hr", "snow_in_hr")},
        "checkpoint_count": len(checkpoints),
        "checkpoints_not_listed": len(checkpoints) - len(listed),
        "checkpoints": [_row(c, clock) for c in listed],
    }


def _select(checkpoints: list[dict]) -> list[dict]:
    """Every checkpoint if they fit; otherwise the riskiest ones, then an even spread of the rest."""
    if len(checkpoints) <= MAX_CHECKPOINTS_PER_ROUTE:
        return checkpoints
    keep = {0, len(checkpoints) - 1}
    for key in ("wind_mph", "rain_in_hr", "snow_in_hr"):
        peak = _peak(checkpoints, key)
        if peak and "checkpoint" in peak:
            keep.add(peak["checkpoint"])
    # Unknown risk ranks with the hazards: it must not go unmentioned.
    notable = [c for c in checkpoints if c["risk"] is None or c["risk"]["overall_score"] > 0]
    notable.sort(key=lambda c: -5 if c["risk"] is None else -c["risk"]["overall_score"])
    for c in notable:
        if len(keep) >= MAX_CHECKPOINTS_PER_ROUTE:
            break
        keep.add(c["index"])
    rest = [c["index"] for c in checkpoints if c["index"] not in keep]
    free = MAX_CHECKPOINTS_PER_ROUTE - len(keep)
    if free > 0:
        keep.update(rest[i * len(rest) // free] for i in range(min(free, len(rest))))
    return [c for c in checkpoints if c["index"] in keep]


def _peak(checkpoints: list[dict], key: str) -> dict | None:
    known = [c for c in checkpoints if c["weather"]]
    if not known:
        return None
    top = max(known, key=lambda c: c["weather"][key])
    if top["weather"][key] <= 0:
        return {"value": 0}  # measured as zero everywhere, which is not the same as unknown
    return {"value": round(top["weather"][key], 3), "checkpoint": top["index"], "mile": round(top["distance_mi"])}


def _row(c: dict, clock) -> list:
    where = [c["index"], round(c["distance_mi"]), clock(c["eta_utc"]), round(c["lat"], 2), round(c["lon"], 2)]
    w, r = c["weather"], c["risk"]
    if w is None or r is None:
        return [*where, *[None] * 7, f"{NO_FORECAST} ({c['unavailable_reason']})"]
    gust = None if w["gust_mph"] is None else round(w["gust_mph"])
    measured = [round(w["wind_mph"], 2), gust, round(w["rain_in_hr"], 3), round(w["snow_in_hr"], 3)]
    return [*where, *measured, r["wind"], r["rain"], r["snow"], r["overall"]]


def _clock(tz_name: str):
    try:
        tz = ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        tz = ZoneInfo("UTC")
    return lambda iso: datetime.fromisoformat(iso).astimezone(tz).strftime("%a %b %d %H:%M %Z")


def _duration(seconds: float) -> str:
    minutes = round(seconds / 60)
    return f"{minutes // 60}h {minutes % 60:02d}m"


def _label(value) -> str:
    """Labels are written by users or map editors: keep them to one short printable line."""
    text = " ".join("".join(ch if ch.isprintable() else " " for ch in str(value)).split())
    return text[:MAX_LABEL_CHARS]
