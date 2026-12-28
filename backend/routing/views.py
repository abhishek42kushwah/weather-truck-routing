import logging

from django.conf import settings
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view, throttle_classes
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from routing.models import TripAnalysis
from routing.serializers import GeocodeQuerySerializer, ReverseGeocodeQuerySerializer, TripAnalyzeSerializer
from routing.services import geocoding
from routing.services.heatmap import build_heatmap
from routing.services.trip_analysis import TripRequest, analyze_trip

logger = logging.getLogger(__name__)


class GeocodeThrottle(AnonRateThrottle):
    scope = "geocode"
    rate = "120/min"  # autocomplete issues many small requests


def _analysis_payload(analysis: TripAnalysis) -> dict:
    return {
        "id": str(analysis.id),
        "created_at": analysis.created_at.isoformat(),
        "request": analysis.request,
        **analysis.result,
    }


@api_view(["GET"])
@throttle_classes([])  # a throttled health check would make the platform restart the service
def health(request):
    return Response({"data": {"status": "ok"}})


@api_view(["POST"])
def analyze(request):
    serializer = TripAnalyzeSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    trip = TripRequest(
        origin=dict(data["origin"]),
        destination=dict(data["destination"]),
        departure_local=data["departure_local"],
        load_lb=data["load_lb"],
        interval_mi=int(data["interval_mi"]),
    )
    result = analyze_trip(trip)
    analysis = TripAnalysis.objects.create(request=serializer.data, result=result)
    return Response({"data": _analysis_payload(analysis)}, status=201)


@api_view(["GET"])
def trip_detail(request, analysis_id):
    analysis = get_object_or_404(TripAnalysis, pk=analysis_id)
    return Response({"data": _analysis_payload(analysis)})


@api_view(["GET"])
def trip_heatmap(request, analysis_id):
    analysis = get_object_or_404(TripAnalysis, pk=analysis_id)
    return Response({"data": build_heatmap(analysis.result)})


@api_view(["GET"])
@throttle_classes([GeocodeThrottle])
def geocode(request):
    params = GeocodeQuerySerializer(data=request.query_params)
    params.is_valid(raise_exception=True)
    return Response({"data": geocoding.search(params.validated_data["q"])})


@api_view(["GET"])
@throttle_classes([GeocodeThrottle])
def reverse_geocode(request):
    params = ReverseGeocodeQuerySerializer(data=request.query_params)
    params.is_valid(raise_exception=True)
    label = geocoding.reverse(params.validated_data["lat"], params.validated_data["lon"])
    return Response({"data": {"label": label}})


def spa_index(request):
    index = settings.FRONTEND_DIST / "index.html"
    if not index.exists():
        raise Http404("Frontend build not found. Run `npm run build` in frontend/.")
    return FileResponse(index.open("rb"), content_type="text/html")
