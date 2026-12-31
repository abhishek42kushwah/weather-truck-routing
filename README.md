# RouteSafe — Weather-Aware Truck Routing

A React + Django web app that helps a truck driver pick the safest route. It weighs the
forecast weather at each point the truck will reach, the load weight, and the travel time.

For a trip (origin, destination, departure time, load weight) the app:

1. Generates up to **3 real truck routes** from a routing engine.
2. Places **checkpoints every 10 / 25 / 50 miles** (25 by default) and estimates the **truck's arrival time at each one**.
3. Fetches the **hourly forecast for that place at that arrival time**: wind, rain and snow.
4. Classifies each checkpoint with the assessment's **risk table and load rules**.
5. **Recommends a route** using a strict priority order: fewest Severe miles → fewest High miles → lowest average risk → shortest time.
6. Shows the routes, checkpoints, risk levels, ETAs and route summaries on a map, plus a **corridor weather heatmap with a 0–48 h forecast slider**.
7. Answers questions about the trip through **RouteSafe Assistant**, an optional AI chat that explains the results.
8. Lists earlier trips in **Trip History** and reopens each one exactly as it was saved.

---

## Contents

- [Quick start](#quick-start)
- [Architecture](#architecture)
- [External APIs](#external-apis)
- [Business rules](#business-rules-as-implemented)
- [Decisions where the assessment is silent](#decisions-where-the-assessment-is-silent)
- [Trip History](#trip-history)
- [RouteSafe Assistant](#routesafe-assistant)
- [API reference](#api-reference)
- [Environment variables](#environment-variables)
- [Testing](#testing)
- [Deployment](#deployment)
- [Known limitations](#known-limitations)

---

## Quick start

Requirements: Python 3.12+, Node 20+. No API keys are needed to plan trips: every
map and weather provider has a free public endpoint. Only the optional [assistant](#routesafe-assistant) needs credentials.

```bash
# Backend (http://127.0.0.1:8000)
cd backend
python -m venv .venv
.venv/Scripts/activate            # Windows;  source .venv/bin/activate on macOS/Linux
pip install -r requirements-dev.txt
export DJANGO_DEBUG=true          # PowerShell: $env:DJANGO_DEBUG="true"
python manage.py migrate
python manage.py runserver

# Frontend dev server (http://localhost:5173, proxies /api to :8000)
cd frontend
npm install
npm run dev
```

Single-server mode (as in production): run `npm run build` in `frontend/`. Django then serves
the built app at `http://127.0.0.1:8000/`.

---

## Architecture

```
frontend/ (React 19 · TypeScript · Vite · Tailwind 4 · react-leaflet · TanStack Query · Zustand)
  src/api/          typed API client, response contracts, query hooks
  src/lib/          pure logic: validation, formatting, heatmap banding, truck position
  src/store/        Zustand UI state (view, selected route/checkpoint, forecast hour, layer), known trip ids
  src/components/   form, route cards, checkpoint list/details, forecast panel
  src/components/assistant/  chat button, chat window, conversation hook
  src/components/map/  RouteMap + CorridorHeatLayer (custom canvas layer)

backend/ (Django 5.2 · Django REST Framework)
  routing/risk/engine.py           pure risk engine (thresholds + load rules), no I/O
  routing/services/routing.py      Valhalla truck routes, alternatives, de-duplication
  routing/services/geocoding.py    Photon search + reverse geocoding
  routing/services/weather.py      Open-Meteo hourly forecasts, ETA sampling, offline timezone lookup
  routing/services/checkpoints.py  checkpoint placement, ETAs, mile coverage
  routing/services/route_risk.py   per-checkpoint evaluation, per-route aggregation
  routing/services/recommendation.py  lexicographic ranking, No Travel exclusion
  routing/services/trip_analysis.py   orchestration + response building
  routing/services/trip_history.py    search, filters and paging over saved analyses
  routing/services/heatmap.py      corridor sampling, 49 hourly frames
  routing/services/http.py         shared session: timeouts, retries, error mapping
  routing/assistant/               chat: provider adapter, trip context, prompt, service
  routing/views.py                 thin DRF views; serializers.py validates input
```

**Request flow for `POST /api/trips/analyze/`:**

```
validate input ─▶ resolve origin timezone ─▶ departure → UTC
      ─▶ Valhalla: primary + alternates  ║  first variant (in parallel)
      ─▶ de-duplicate routes, request more variants only if < 3
      ─▶ checkpoints per route (distance, ETA, mile coverage)
      ─▶ one batched Open-Meteo fetch for all checkpoints (departure → last arrival)
      ─▶ risk per checkpoint ─▶ summary per route ─▶ recommendation
      ─▶ persist TripAnalysis (shareable via ?trip=<id>) ─▶ JSON
```

The heatmap is a separate request (`GET /api/trips/<id>/heatmap/`). The route results
appear first, and the corridor forecast loads in the background. All 49 hourly frames arrive in one
response, so moving the slider never waits on the network. Each slider change just redraws one
`requestAnimationFrame`-batched canvas.

**Persistence.** One `TripAnalysis` row per analysis (request + result as JSON). It makes
results shareable by URL and lets the heatmap endpoint reuse the analyzed routes. Provider
responses are cached in Django's cache (routes 30 min, weather 30 min, geocoding 24 h).

---

## External APIs

| Purpose | Provider | Why |
|---|---|---|
| Routing | **Valhalla** (FOSSGIS public server) | Real **truck** costing; native `alternates`; per-maneuver times that make checkpoint ETAs reflect road speeds. No key. |
| Weather | **Open-Meteo** forecast API | Hourly `wind_speed_10m`, `rain`, `showers`, `snowfall` in mph/inches; up to 16 days; many locations per request. No key. |
| Weather fallback | **MET Norway** Locationforecast | Used when Open-Meteo fails or is rate limited. Hourly for about 2.5 days. Hours it doesn't cover, and rain/snow while snow or sleet falls (it gives water, not depth), are unavailable, never zero. Results name the provider that was used. No key. |
| Geocoding | **Photon** (komoot) | Built for search-as-you-type. Nominatim's usage policy forbids autocomplete. No key. |
| Place search fallback | **Open-Meteo** geocoding, called from the browser | Used when the server's place search fails (free hosts' shared IPs are often refused), or first with `VITE_PLACE_SEARCH=browser`. Cities and towns, not street addresses. No key. |
| Assistant (optional) | **Google Gemini** or **Anthropic** (Claude) | Explains results in plain language. Needs credentials. |
| Basemap | OpenStreetMap tiles | Configurable through `VITE_TILE_URL` (CARTO's free tiles now require a key). |

Every provider URL can be changed through environment variables, so self-hosted instances
can be used in production.

---

## Business rules as implemented

### Risk thresholds (`backend/routing/risk/engine.py`)

| Condition | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Wind (mph) | < 25 | 25 ≤ w < 35 | 35 ≤ w < 45 | 45 ≤ w < 55 | **≥ 55** |
| Rain (in/hr) | < 0.10 | 0.10 ≤ r < 0.25 | 0.25 ≤ r < 0.50 | 0.50 ≤ r ≤ 1.00 | **> 1.00** |
| Snow (in/hr) | < 0.5 | 0.5 ≤ s < 1.0 | 1.0 ≤ s < 2.0 | 2.0 ≤ s ≤ 3.0 | **> 3.0** |

The assessment's ranges share endpoints (e.g. "0.10–0.25" and "0.25–0.50"). Every band is
**lower-inclusive**, matching the wind row's explicit `<25 … ≥55`. Rain and snow "No Travel" is
strictly greater than the top value, as written (`>1.00`, `>3.0`). Values are **never rounded
before classification**.

### Load rules

- Wind ≥ 55 mph → No Travel for any load.
- Wind 45–54 mph **and** load > 30,000 lb → No Travel.
- Wind 35–44 mph **and** load > 40,000 lb → Severe.

**Overall checkpoint risk** = the highest of (load-adjusted wind, rain, snow). The API returns
both the weather-only risk and the load-adjusted risk, plus the rule that fired and the
condition(s) that set the level.

Severity order: **Low < Moderate < High < Severe < No Travel** (scored 0–4).

### Recommendation (`backend/routing/services/recommendation.py`)

A strict lexicographic comparison, with no weighted score:

1. Fewest **Severe** miles → 2. fewest **High** miles → 3. lowest **average risk** → 4. shortest **travel time**.

- A route with any **No Travel** checkpoint is flagged **unsafe** and never recommended.
- A route with any checkpoint **lacking a forecast** has unknown risk and is not recommended.
- If no route qualifies, the response says so (`no_safe_route` or `insufficient_data`) instead of
  picking one anyway.
- The response lists, for every other route, the criterion that decided against it (for example,
  "Fewer High-risk miles than Route C: 0.0 mi vs 25.0 mi").

---

## Decisions where the assessment is silent

| Topic | Decision |
|---|---|
| **Risk miles** | Each checkpoint covers the road from the midpoint with the previous checkpoint to the midpoint with the next. These spans add up exactly to the route length. |
| **Average risk** | Mileage-weighted mean of checkpoint severity scores (Low = 0 … No Travel = 4). |
| **Comparison precision** | Miles compared at 0.1 mi, average risk at 0.001, time at 1 s, so tiny floating-point differences in the geometry can't decide the ranking. Exact ties keep the routing engine's order. |
| **Wind metric** | Sustained 10 m wind speed is classified. Gusts are shown for context only. |
| **Rain intensity** | Open-Meteo `rain + showers` (large-scale + convective), the accumulation over the preceding hour = in/hr. If either part is missing, the checkpoint is unavailable. The sum is rounded to 6 decimals only to remove floating-point noise at the thresholds. |
| **Value at ETA** | Wind is interpolated linearly between hours. Rain and snow use the hourly accumulation whose interval contains the ETA. |
| **ETAs** | Valhalla's per-maneuver travel times, spread along each maneuver's geometry. ETAs **do not include rest breaks or HOS limits**. |
| **Departure timezone** | The entered date/time is read as **local time at the origin** (timezone looked up offline with `tzfpy`). All ETAs are shown in that timezone. |
| **Departure window** | From now (30 min grace) up to 14 days ahead. Checkpoints reached after the forecast horizon (23:00 UTC on day 16) are marked unavailable, **never filled with other data**. |
| **Fewer than 3 routes** | If Valhalla returns fewer alternates, the app asks it for preference variants (shortest distance, a different corridor forced by closing points on the primary route, avoid tolls, fewer highways). Each is a real engine result with a label saying how it was made. Near-duplicates (≥ 85% of road miles in common) are dropped. If 3 distinct routes still aren't found, the UI says so. |
| **Heatmap time axis** | The slider runs from T+0 (the departure hour) to T+48 h. Frames sit on whole hours. The map also shows where the truck is expected to be at that clock time. |
| **Heatmap meaning** | Raw weather intensity colored with the same threshold bands (sent by the API, defined only in the risk engine). Load rules apply to checkpoint risk, not the heatmap. |
| **Checkpoint markers** | Drawn for the selected route only, to keep the map readable. Every route's line is colored by its checkpoint risk. |

---

## Trip History

**Trip History** in the header lists earlier analyses, with search by origin or destination, filters for
analysis date, overall risk and recommended route, newest/oldest sorting, and pages of 10. **Overall risk** is
the worst level on the recommended route. A trip without one shows "No safe route" or "Unknown".

**List or map.** The switch at the top shows the same page of trips on a map. A dashed line joins each trip's start
and end, colored by overall risk (the most serious one where trips overlap). It is not the road route. Selecting a trip
loads and draws its saved recommended route, or every route if none was recommended.

**Whose trips are listed.** There are no user accounts: a trip's unguessable id is what grants access to it. A
list of every trip would hand out those ids, so there isn't one. The browser remembers the ids of the
trips it analyzed or opened (`localStorage`, up to 500), and the server searches only among those. To add an
older trip, open its `?trip=<id>` link once. The list does not follow you to another browser, and clearing site
data empties it. The trips themselves stay in the database.

**Saved means saved.** A reopened trip shows the stored routes, checkpoint weather, risk levels, ETAs and
recommendation. Nothing is fetched or calculated again, and a banner gives the original analysis time.

**The corridor heatmap is not stored**, so a saved trip (also one opened by link or page reload) says it is
unavailable. While the trip's 48-hour window lasts, a button can load the current forecast, marked
"Not the original forecast". Storing the original would take one nullable JSON column on `TripAnalysis`, filled
when a new trip's heatmap first loads. Older trips would still have none.

---

## RouteSafe Assistant

A chat window (button at the bottom right) that explains the open trip: why a route was recommended,
what the weather risks are, which checkpoints are worst, how the load matters and how the routes
compare. Without an open trip it answers questions about using the app.

**The assistant explains and never decides.** Risk levels, ranking and the recommendation come from the
Django engines. The model has no tools, so a chat message can't change a route, delete a trip or do
anything else in the app.

```
React chat ── {message, trip_id, route_id, conversation} ─▶ POST /api/assistant/chat/
   validate + per-IP limit ─▶ load the saved trip by id ─▶ context.py: facts copied from the saved result
   ─▶ prompt.py: fixed rules ─▶ providers.py: AI call ─▶ {reply, conversation, …}
```

- **Trip facts come only from the database.** The browser sends an id, never route or weather data. Up to
  40 checkpoints per route are included, hazardous and unknown ones first. Missing forecasts are sent as
  "unavailable", not zero.
- **Access** follows the rest of the app: there are no accounts, so whoever has a trip's unguessable UUID
  (its share link) can view it and ask about it. A chat sees only that one trip.
- **Follow-ups** use a signed `conversation` token holding the last 6 exchanges. It is tied to its trip,
  lasts 12 hours and can't be edited to fake earlier replies. If it has expired, the answer ignores it and the chat says so. Nothing is stored in the database, and a page
  reload starts a new chat.
- **Prompt injection:** the rules are in the system prompt, and trip data is passed as escaped JSON marked as
  data. The prompt contains no secrets. Replies are shown as formatted text, with links, images and HTML removed.

### Setup

Choose Google Gemini or Anthropic, and restart the backend after setting the variables.

**Gemini** (key from [Google AI Studio](https://aistudio.google.com/)):

```bash
# backend/.env
GEMINI_ENABLED=true
GEMINI_API_KEY=...
```

It uses the `google-genai` SDK's Interactions API with `store=False`. `GEMINI_MODEL` selects the model
(default `gemini-3.8-flash`); if Google reports it as overloaded, try `gemini-3.6-flash`. `GEMINI_MAX_OUTPUT_TOKENS`
is the budget for the reply. Gemini's cap also counts hidden thinking, so the app allows 2,000 tokens on top of it.

**Anthropic** (used when `GEMINI_ENABLED` is not true):

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

On a server, set the key as a secret. Never put it in a `VITE_*` variable: those are built into
the public JavaScript. Without credentials the chat says it is unavailable, and everything else works.

**Other models and providers.** `AI_MODEL` selects the Claude model. The default, `claude-opus-5-6`,
requires 30-day data retention; under zero data retention use `claude-opus-5-5`. To add another provider,
write a class with `configured` and `complete()` in `routing/assistant/providers.py`, add it to `PROVIDERS`
and select it with `AI_PROVIDER`.

**Privacy.** Each question sends the provider the trip's place names, times, load, route and weather results,
and the recent conversation. With Gemini, `store=False` opts out of stored interactions; Google's terms still
govern how it handles requests, so check them for your account's tier.

### Usage

```bash
curl -X POST http://127.0.0.1:8000/api/assistant/chat/ -H "Content-Type: application/json" \
  -d '{"message": "Why was this route recommended?", "trip_id": "<uuid from trips/analyze>"}'
```

```json
{"data": {"reply": "…Markdown…", "conversation": "…token…", "conversation_expired": false,
          "trip_id": "…uuid…", "trip_context_used": true, "provider": "gemini"}}
```

For a follow-up, send the returned `conversation` with the next message. Other questions to try: "Compare all
three routes", "Which checkpoints have the highest risk?", "How does my truck load affect route safety?"

### Limits

| Limit | Default | Setting |
|---|---|---|
| Message length | 2,000 characters | `CHAT_MAX_MESSAGE_LENGTH` |
| Messages per IP | 10 per minute | `AI_RATE_LIMIT` |
| Messages per UTC day, all users | 500 | `AI_DAILY_LIMIT` |
| Simultaneous chats | 2 | `AI_MAX_CONCURRENT` |
| Wait for Gemini | 20 s, no automatic retry | `GEMINI_TIMEOUT_SECONDS` |
| Wait for Anthropic | 45 s per attempt, one retry | `AI_TIMEOUT_SECONDS` |

The request limits (all but message length and wait) are counted **per worker process**, so the real ceiling is the value times the
number of workers. The chat cap keeps slow AI calls from using up the threads that analyze trips.

---

## API reference

Every response uses an envelope: success → `{"data": …}`, error → `{"error": {"code", "message", "details"}}`.

| Method & path | Purpose |
|---|---|
| `GET /api/health/` | Liveness check. |
| `POST /api/trips/analyze/` | Full analysis (routes, checkpoints, risk, recommendation). Saved; returns `201`. |
| `GET /api/trips/<uuid>/` | Fetch a saved analysis, exactly as stored. |
| `POST /api/trips/history/` | Page through saved trips. Read-only; see below. |
| `GET /api/trips/<uuid>/heatmap/` | Corridor forecast: points × 49 hourly frames for wind/rain/snow. Always the provider's current data, not what the analysis used. |
| `GET /api/geocode/?q=<text>` | Location autocomplete (min. 3 chars). |
| `GET /api/geocode/reverse/?lat=&lon=` | Place name for a checkpoint (loaded when a checkpoint is opened). |
| `GET /api/assistant/` | `{"available": bool, "max_message_length": int}`: whether an AI provider is configured, and its message limit. |
| `POST /api/assistant/chat/` | Ask the assistant. `message` is required; `trip_id`, `route_id` (route on screen) and `conversation` are optional. |

The assessment brief suggests separate `routes/generate` and `weather/checkpoints` endpoints.
They are combined into `trips/analyze`, because checkpoint ETAs depend on the routes and the
recommendation depends on every checkpoint. Splitting them would mean extra round trips and
duplicated validation. The heatmap stays separate so it can load lazily.

**`POST /api/trips/history/` body.** Only `trip_ids` is required (up to 500). It is a POST because the list can be
too long for a URL.

```json
{
  "trip_ids": ["…uuid…"], "search": "dallas",
  "analyzed_from": "2026-12-01", "analyzed_to": "2026-12-31", "timezone": "America/Chicago",
  "risk": "Severe", "recommended_route": "A", "sort": "newest", "page": 1, "page_size": 10
}
```

`risk` is `Low`, `Moderate`, `High`, `Severe`, `no_safe_route` or `insufficient_data`. `page_size` is at most 50. The
response is `{"data": {"results": […], "count", "page", "pages"}}`. Unknown ids are left out, and a page past the end
returns the last one.

**`POST /api/trips/analyze/` body**

```json
{
  "origin":      {"label": "Chicago, Illinois", "lat": 41.8781, "lon": -87.6298},
  "destination": {"label": "Denver, Colorado",  "lat": 39.7392, "lon": -104.9903},
  "departure_local": "2027-01-05T08:00",
  "load_lb": 42000,
  "interval_mi": 25
}
```

**Response (abridged)**

```jsonc
{"data": {
  "id": "…uuid…", "timezone": "America/Chicago", "departure_utc": "2027-01-05T14:00:00+00:00",
  "routes": [{
    "id": "A", "label": "Fastest truck route", "source": "primary",
    "distance_mi": 1016.62, "duration_s": 56700, "arrival_utc": "…", "major_roads": ["I 80", "I 76 West"],
    "risk": {"status": "ok", "miles": {"Low": 990.1, "Moderate": 26.5, "High": 0, "Severe": 0, "No Travel": 0},
             "unavailable_miles": 0, "average_risk": 0.026, "max_level": "Moderate",
             "no_travel_checkpoints": [], "unavailable_checkpoints": []},
    "checkpoints": [{
      "index": 3, "lat": 41.9055, "lon": -88.9904, "distance_mi": 75.0, "eta_utc": "…", "elapsed_s": 4428,
      "coverage_mi": [62.5, 87.5], "status": "ok",
      "weather": {"wind_mph": 26.28, "gust_mph": 30.9, "rain_in_hr": 0.0, "snow_in_hr": 0.0, "valid_hour_utc": "…"},
      "risk": {"wind": "Moderate", "rain": "Low", "snow": "Low", "weather": "Moderate",
               "load_adjusted_wind": "Moderate", "overall": "Moderate", "load_rule": null, "drivers": ["wind"]}
    }],
    "segments": [{"checkpoint": 3, "level": "Moderate", "coords": [[41.9, -88.9], …]}],
    "rank": 1
  }],
  "recommendation": {"status": "recommended", "route_id": "A", "reasons": ["…"], "ranking": ["A","C","B"], "excluded": []},
  "notices": [], "thresholds": {…}
}}
```

Error codes: `validation_error` (400), `invalid_trip` (400, e.g. departure in the past),
`not_found` (404), `no_route` (422), `upstream_unavailable` (502), `throttled` (429).
Assistant only: `assistant_unavailable` (503, not configured), `assistant_busy` (503), `assistant_timeout` (504),
`assistant_error` (502), `assistant_refused` (422), `assistant_quota` (429, daily limit).

---

## Environment variables

See [`.env.example`](.env.example) for the full list. For local development, put them in `backend/.env`: `manage.py` loads it, and variables set in the shell take priority. In production, set them on the hosting platform; gunicorn does not read `.env`. The main ones:

| Variable | Default | Notes |
|---|---|---|
| `DJANGO_DEBUG` | `false` | `true` for local development. |
| `DJANGO_SECRET_KEY` | — | **Required** when debug is off. |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated. |
| `DATABASE_URL` | SQLite file | PostgreSQL in production, e.g. `postgres://…`. |
| `CORS_ALLOWED_ORIGINS` | Vite dev origins | Only needed when the frontend is served from another origin. |
| `VALHALLA_URL` / `PHOTON_URL` / `OPEN_METEO_URL` | public endpoints | Point to self-hosted or paid instances. |
| `OPEN_METEO_API_KEY` | empty | Only for Open-Meteo's commercial endpoint. |
| `HTTP_TIMEOUT_SECONDS` | `20` | Per provider request (routing allows 45 s). |
| `API_RATE_LIMIT` | `60/min` | DRF anonymous throttle per IP, counted per worker process. |
| `NUM_PROXIES` | unset | Number of trusted reverse proxies. **Set it in production**: while unset, a caller can evade the throttle by forging `X-Forwarded-For`. Too low a value makes all users share one limit. |
| `GEMINI_ENABLED` / `GEMINI_API_KEY` | `false` / empty | Both are needed to run the [assistant](#routesafe-assistant) on Gemini. The key is secret. |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Gemini model. |
| `GEMINI_MAX_OUTPUT_TOKENS` / `GEMINI_THINKING_LEVEL` | `800` / `low` | Reply budget (2,000 thinking tokens are allowed on top), and how much the model thinks. |
| `GEMINI_TIMEOUT_SECONDS` | `20` | Wait for a Gemini answer. |
| `CHAT_MAX_MESSAGE_LENGTH` | `2000` | Longest chat message, for any provider. |
| `AI_PROVIDER` | unset | `gemini` or `anthropic`. Unset, `GEMINI_ENABLED` decides. Set but empty switches the assistant off. |
| `ANTHROPIC_API_KEY` / `AI_MODEL` | empty / `claude-opus-5-6` | Secret key and model for Anthropic. |
| `AI_EFFORT` / `AI_MAX_TOKENS` | `medium` / `8000` | Anthropic only. How much the model thinks, and the cap on thinking plus reply. |
| `AI_REFUSAL_FALLBACK` | `true` | Lets Anthropic retry a declined question on another Claude model. |
| `AI_TIMEOUT_SECONDS`, `AI_RATE_LIMIT`, `AI_DAILY_LIMIT`, `AI_MAX_CONCURRENT` | see [Limits](#limits) | Assistant time and cost limits. |
| `VITE_API_BASE_URL` | empty | Build-time. Empty = same origin. |
| `VITE_PLACE_SEARCH` | empty | Build-time. `browser` searches places from the browser first (cities and towns only) and asks the server only if that fails. Set in `vercel.json`, because the free backend host can't reach Photon. |
| `VITE_TILE_URL` | OSM tiles | Build-time basemap URL. |

Secrets stay on the server. The frontend talks to this backend, the map tile server and, for the
place search fallback, directly to Open-Meteo.

---

## Testing

```bash
cd backend && DJANGO_DEBUG=true python -m pytest     # 234 tests
cd backend && ruff check . && ruff format --check .
cd frontend && npm test                               # 102 tests (Vitest + Testing Library)
cd frontend && npm run lint && npm run build          # oxlint, tsc strict, Vite build
```

**Backend coverage:** every threshold boundary (wind 24.99/25/35/45/55, rain 0.09/0.10/0.25/0.50/1.00/>1.00,
snow 0.49/0.50/1.00/2.00/3.00/>3.00), load rules at 30,000/30,001/40,000/40,001 lb, checkpoint
placement and mile coverage, ETAs at mixed speeds, ETA-based forecast lookup, the forecast horizon,
timezone conversion, every recommendation priority level and tiebreak, No Travel and incomplete-data
handling, API validation, upstream timeouts/errors, Valhalla error mapping, and route de-duplication.

**Frontend coverage:** form validation and submission through autocomplete, interval selection,
server field errors, loading state; route card badges and risk numbers; checkpoint details
(weather-only vs load-adjusted risk, unavailable forecasts); slider range, clamping and layer
legends; app-level loading, error, no-safe-route and shared-trip states.

**Trip History coverage:** listing, paging, search, date/risk/route filters, sorting, invalid filters, trips outside
the caller's list, and that reopening a trip returns the stored data unchanged with every provider and
risk function disabled; in the UI, filters, paging, loading/empty/error states opening a saved trip, and the map view (Leaflet itself is mocked).

**Assistant coverage:** valid and invalid requests, no provider, timeouts and provider errors, rate and daily
limits, trip context, unknown trips, missing forecasts, forged or foreign conversation tokens and prompt
injection; in the UI, open/close, sending, typing, errors, retry, clearing, trip changes and follow-ups.

External APIs, including the AI, are mocked in the automated tests. The routing and weather pipeline was also
run by hand against the live providers. The assistant was only partly (see [Known limitations](#known-limitations)).

---

## Deployment

One container serves both the API and the built SPA (WhiteNoise), backed by PostgreSQL.

- **Docker:** `docker build -t routesafe . && docker run -p 8000:8000 -e DJANGO_SECRET_KEY=… -e DJANGO_ALLOWED_HOSTS=… -e DATABASE_URL=… routesafe`
  (migrations run on start).
- **Render:** [`render.yaml`](render.yaml) defines the web service and a Postgres database.
  Connect the repo as a Blueprint and set `DJANGO_CSRF_TRUSTED_ORIGINS` to the public URL.
- In production, `DJANGO_SECURE_SSL_REDIRECT` defaults to on. Turn on HSTS with `DJANGO_HSTS_SECONDS`
  once HTTPS is confirmed.
- The cache is per process (`LocMemCache`). With several instances, a shared cache (e.g. Redis)
  would raise hit rates. Results are still correct either way.

---

## Known limitations

- **Trip length (public Valhalla):** the FOSSGIS server rejects trips longer than about 1,500 km (~930 mi)
  straight-line. The app shows a clear message. A self-hosted Valhalla (`VALHALLA_URL`) removes the limit.
- **Route alternatives:** Valhalla often returns only one alternate for long trips. The extra routes
  are real engine results under different preferences, and the UI says when fewer than 3 distinct routes exist.
- **Public endpoint fair use:** Valhalla, Photon and Open-Meteo's free tier have rate limits
  (Open-Meteo: 600 calls/min, 10,000/day, where each location counts as a call). One analysis
  uses 2–5 routing calls. Its weather cost is one call per unique checkpoint plus up to 180 for the heatmap:
  about 260 for Dallas → Atlanta at 25 mi, so the free tier covers roughly two new trips a minute and 35–40 a day.
  When the limit is hit the app says so and the heatmap offers a retry.
- **Forecast horizon:** about 15 days. Later checkpoints are marked unavailable, and those routes
  aren't recommended.
- **Point forecasts, not radar:** the heatmap samples about 180 points across the corridor (≈ every
  12–40 mi). It shows model forecasts, not observed precipitation.
- **ETAs** use the engine's truck speed model. They don't include rest breaks, HOS limits, traffic or
  weather slowdowns. Valhalla's truck costing isn't given the load weight (no gross-weight input).
- **Assistant barely tested live:** a few questions were answered correctly by `gemini-3.5-flash-lite` and
  `gemini-3.6-flash`. The default, `gemini-3.8-flash`, only returned "high demand" errors at the time, and the
  Anthropic provider has never been run live. Try the suggested questions on your chosen model before relying on it.
- **Assistant answers can be wrong.** The rules tell the model to use only the trip data, but no prompt
  guarantees that. The route cards and the recommendation remain the authority.
- **Not verified here:** the Docker image and PostgreSQL were not run in this development
  environment (the code paths are standard: `dj-database-url`, `psycopg`). Tests use SQLite.
