from routing.risk.engine import RiskLevel
from routing.services.recommendation import Candidate, RecommendationStatus, recommend
from routing.services.route_risk import RouteRiskSummary


def summary(severe=0.0, high=0.0, low=100.0, avg=None, no_travel=(), unavailable=()):
    miles = {level: 0.0 for level in RiskLevel}
    miles[RiskLevel.SEVERE], miles[RiskLevel.HIGH], miles[RiskLevel.LOW] = severe, high, low
    return RouteRiskSummary(
        miles_by_level=miles,
        unavailable_miles=0.0,
        average_risk=avg if avg is not None else 0.0,
        max_level=RiskLevel.LOW,
        no_travel_checkpoints=list(no_travel),
        unavailable_checkpoints=list(unavailable),
    )


def cand(route_id, duration_h=10.0, **kw):
    return Candidate(route_id, f"Route {route_id}", duration_h * 3600, summary(**kw))


def test_fewest_severe_miles_wins_over_everything_else():
    rec = recommend(
        [
            cand("A", severe=10, high=0, avg=0.1, duration_h=8),
            cand("B", severe=5, high=200, avg=2.0, duration_h=20),
        ]
    )
    assert rec.route_id == "B"
    assert "Severe" in rec.reasons[0]


def test_high_miles_break_severe_tie():
    rec = recommend([cand("A", severe=5, high=30), cand("B", severe=5, high=20, duration_h=30)])
    assert rec.route_id == "B"
    assert rec.ranking == ["B", "A"]


def test_average_risk_breaks_high_tie():
    rec = recommend([cand("A", avg=0.5, duration_h=1), cand("B", avg=0.4, duration_h=99)])
    assert rec.route_id == "B"
    assert "average risk" in rec.reasons[0]


def test_travel_time_is_last_tiebreaker():
    rec = recommend([cand("A", duration_h=12), cand("B", duration_h=11), cand("C", duration_h=13)])
    assert rec.ranking == ["B", "A", "C"]
    assert "tied on Severe miles, High miles, average risk" in rec.reasons[0]


def test_float_noise_does_not_decide():
    rec = recommend([cand("A", high=10.01, duration_h=9), cand("B", high=10.03, duration_h=10)])
    assert rec.route_id == "A"  # high miles tie at 0.1 mi precision; time decides


def test_exact_tie_keeps_provider_order():
    rec = recommend([cand("A"), cand("B")])
    assert rec.ranking == ["A", "B"]


def test_no_travel_route_is_excluded_even_if_otherwise_best():
    rec = recommend([cand("A", duration_h=5, no_travel=[3]), cand("B", severe=40, duration_h=20)])
    assert rec.status == RecommendationStatus.RECOMMENDED
    assert rec.route_id == "B"
    assert "A" in rec.excluded and "No Travel" in rec.excluded["A"]
    assert rec.ranking == ["B"]


def test_all_no_travel_means_no_safe_route():
    rec = recommend([cand("A", no_travel=[1]), cand("B", no_travel=[2, 3])])
    assert rec.status == RecommendationStatus.NO_SAFE_ROUTE
    assert rec.route_id is None
    assert set(rec.excluded) == {"A", "B"}


def test_incomplete_data_is_never_recommended():
    rec = recommend([cand("A", unavailable=[7]), cand("B", unavailable=[2])])
    assert rec.status == RecommendationStatus.INSUFFICIENT_DATA
    assert rec.route_id is None


def test_no_travel_takes_precedence_over_incomplete_in_exclusion_reason():
    rec = recommend([cand("A", no_travel=[1], unavailable=[2]), cand("B")])
    assert "No Travel" in rec.excluded["A"]
    assert rec.route_id == "B"
