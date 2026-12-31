"""Location search via Photon (OpenStreetMap data, designed for search-as-you-type)."""

from __future__ import annotations

import hashlib

from django.conf import settings
from django.core.cache import cache

from routing.services.http import parsing, request_json

PROVIDER = "Photon geocoding"
GEOCODE_CACHE_SECONDS = 24 * 60 * 60
MAX_RESULTS = 6


def search(query: str, limit: int = MAX_RESULTS) -> list[dict]:
    query = " ".join(query.split())
    key = "geocode:" + hashlib.sha1(f"{query.lower()}|{limit}".encode()).hexdigest()
    cached = cache.get(key)
    if cached is not None:
        return cached

    try:
        body = request_json(
            PROVIDER, "GET", f"{settings.PHOTON_URL}/api/", params={"q": query, "limit": limit, "lang": "en"}, timeout=8
        )
    except Exception:
        data = request_json(
            PROVIDER,
            "GET",
            "https://nominatim.openstreetmap.org/search",
            params={"q": query, "format": "jsonv2", "limit": limit},
            timeout=8,
        )
        results = [
            {"label": d.get("display_name", ""), "lat": float(d["lat"]), "lon": float(d["lon"])}
            for d in data
            if d.get("display_name")
        ]
        cache.set(key, results, GEOCODE_CACHE_SECONDS)
        return results
    results = []
    seen = set()
    with parsing(PROVIDER):
        for feature in body.get("features", []):
            lon, lat = feature["geometry"]["coordinates"][:2]
            label = format_label(feature.get("properties", {}))
            if not label or label in seen:
                continue
            seen.add(label)
            results.append({"label": label, "lat": lat, "lon": lon})
    cache.set(key, results, GEOCODE_CACHE_SECONDS)
    return results


def format_label(props: dict) -> str:
    street = " ".join(p for p in (props.get("housenumber"), props.get("street")) if p)
    parts = [props.get("name") or street, props.get("city"), props.get("state"), props.get("country")]
    deduped: list[str] = []
    for part in parts:
        if part and part not in deduped:
            deduped.append(part)
    return ", ".join(deduped)


def reverse(lat: float, lon: float) -> str | None:
    """Nearest place name for a coordinate (used lazily when a checkpoint is opened)."""
    key = f"revgeo:{lat:.3f},{lon:.3f}"
    cached = cache.get(key)
    if cached is not None:
        return cached or None
    body = request_json(
        PROVIDER,
        "GET",
        f"{settings.PHOTON_URL}/reverse",
        params={"lat": round(lat, 5), "lon": round(lon, 5), "lang": "en"},
        timeout=8,
    )
    features = body.get("features", [])
    props = features[0].get("properties", {}) if features else {}
    # Prefer the settlement; fall back to the feature name (often a road) only if none is known.
    settlement = props.get("city") or props.get("locality") or props.get("district")
    parts = [settlement or props.get("name"), props.get("county"), props.get("state")]
    label = ", ".join(dict.fromkeys(p for p in parts if p))
    cache.set(key, label, GEOCODE_CACHE_SECONDS)
    return label or None
