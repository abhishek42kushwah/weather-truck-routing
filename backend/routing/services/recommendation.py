"""Route recommendation: deterministic lexicographic ranking, no weighted score.

Priority (from the assessment):
  1. Fewest Severe miles
  2. Fewest High miles
  3. Lowest average risk
  4. Shortest travel time

Routes with any No Travel checkpoint are unsafe and never recommended. Routes whose
weather data is incomplete are not recommended either, because their risk is unknown.

Comparison precision: miles are compared at 0.1 mi and average risk at 0.001 so that
floating-point noise from geometry cannot decide a ranking; travel time is compared
to the second.
"""

from __future__ import annotations

from dataclasses import dataclass

from routing.risk.engine import RiskLevel
from routing.services.route_risk import RouteRiskSummary, RouteStatus


@dataclass(frozen=True)
class Candidate:
    route_id: str
    name: str
    duration_s: float
    risk: RouteRiskSummary

    def sort_key(self) -> tuple[float, float, float, int]:
        return (
            round(self.risk.miles(RiskLevel.SEVERE), 1),
            round(self.risk.miles(RiskLevel.HIGH), 1),
            round(self.risk.average_risk or 0.0, 3),
            round(self.duration_s),
        )


class RecommendationStatus:
    RECOMMENDED = "recommended"
    NO_SAFE_ROUTE = "no_safe_route"
    INSUFFICIENT_DATA = "insufficient_data"


@dataclass(frozen=True)
class Recommendation:
    status: str
    route_id: str | None
    message: str
    reasons: list[str]
    ranking: list[str]  # eligible routes, best first
    excluded: dict[str, str]  # route_id -> reason

    def as_dict(self) -> dict:
        return {
            "status": self.status,
            "route_id": self.route_id,
            "message": self.message,
            "reasons": self.reasons,
            "ranking": self.ranking,
            "excluded": [{"route_id": k, "reason": v} for k, v in self.excluded.items()],
        }


_CRITERIA = (
    ("Severe miles", "fewer Severe-risk miles", lambda v: f"{v:.1f} mi"),
    ("High miles", "fewer High-risk miles", lambda v: f"{v:.1f} mi"),
    ("average risk", "a lower average risk", lambda v: f"{v:.3f}"),
    ("travel time", "a shorter travel time", lambda v: _fmt_duration(v)),
)


def _fmt_duration(seconds: float) -> str:
    minutes = round(seconds / 60)
    return f"{minutes // 60}h {minutes % 60:02d}m"


def _deciding_reason(best: Candidate, other: Candidate) -> str:
    for i, (_, phrase, fmt) in enumerate(_CRITERIA):
        a, b = best.sort_key()[i], other.sort_key()[i]
        if a != b:
            prior = [c[0] for c in _CRITERIA[:i]]
            tie = f" (tied on {', '.join(prior)})" if prior else ""
            return f"{phrase[0].upper()}{phrase[1:]} than {other.name}: {fmt(a)} vs {fmt(b)}{tie}."
    return f"Identical on every criterion to {other.name}; listed first by route order."


def recommend(candidates: list[Candidate]) -> Recommendation:
    excluded: dict[str, str] = {}
    eligible: list[Candidate] = []
    for c in candidates:
        if c.risk.status == RouteStatus.NO_TRAVEL:
            n = len(c.risk.no_travel_checkpoints)
            excluded[c.route_id] = f"Unsafe: No Travel conditions at {n} checkpoint{'s' if n != 1 else ''}."
        elif c.risk.status == RouteStatus.INCOMPLETE:
            n = len(c.risk.unavailable_checkpoints)
            excluded[c.route_id] = f"Risk unknown: forecast unavailable for {n} checkpoint{'s' if n != 1 else ''}."
        else:
            eligible.append(c)

    if not eligible:
        any_no_travel = any(c.risk.status == RouteStatus.NO_TRAVEL for c in candidates)
        if any_no_travel:
            return Recommendation(
                RecommendationStatus.NO_SAFE_ROUTE,
                None,
                "No safe route is available: every route has No Travel conditions or unknown risk. "
                "Consider a different departure time.",
                [],
                [],
                excluded,
            )
        return Recommendation(
            RecommendationStatus.INSUFFICIENT_DATA,
            None,
            "No route can be recommended because forecast data is unavailable along every route.",
            [],
            [],
            excluded,
        )

    # sorted() is stable, so exact ties keep the routing provider's order.
    ranked = sorted(eligible, key=Candidate.sort_key)
    best = ranked[0]
    if len(ranked) == 1:
        reasons = ["It is the only route without No Travel conditions or missing forecast data."]
    else:
        reasons = [_deciding_reason(best, other) for other in ranked[1:]]
    return Recommendation(
        RecommendationStatus.RECOMMENDED,
        best.route_id,
        f"{best.name} is recommended.",
        reasons,
        [c.route_id for c in ranked],
        excluded,
    )
