from datetime import date, datetime
from zoneinfo import ZoneInfo

from django.conf import settings
from rest_framework import serializers

from routing.services.checkpoints import ALLOWED_INTERVALS_MI, DEFAULT_INTERVAL_MI
from routing.services.trip_analysis import ROUTE_IDS
from routing.services.trip_history import RISK_FILTERS, SORTS

MAX_LOAD_LB = 200_000  # input sanity bound only; risk rules are unaffected


class LocalDateTimeField(serializers.Field):
    """A naive wall-clock datetime. The origin's timezone is resolved server-side."""

    formats = ("%Y-%m-%dT%H:%M", "%Y-%m-%dT%H:%M:%S")

    def to_internal_value(self, data):
        if not isinstance(data, str):
            raise serializers.ValidationError("Expected a string like 2027-01-15T08:30.")
        for fmt in self.formats:
            try:
                return datetime.strptime(data, fmt)
            except ValueError:
                continue
        raise serializers.ValidationError("Use local wall-clock time like 2027-01-15T08:30, without a UTC offset.")

    def to_representation(self, value):
        return value.strftime("%Y-%m-%dT%H:%M")


class LocationSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=300)
    lat = serializers.FloatField(min_value=-90, max_value=90)
    lon = serializers.FloatField(min_value=-180, max_value=180)


class TripAnalyzeSerializer(serializers.Serializer):
    origin = LocationSerializer()
    destination = LocationSerializer()
    departure_local = LocalDateTimeField(
        help_text="Wall-clock departure time at the origin (YYYY-MM-DDTHH:MM), without a UTC offset."
    )
    load_lb = serializers.FloatField()
    interval_mi = serializers.ChoiceField(choices=ALLOWED_INTERVALS_MI, default=DEFAULT_INTERVAL_MI)

    def validate_load_lb(self, value: float) -> float:
        if value <= 0:
            raise serializers.ValidationError("Load weight must be greater than 0 lb.")
        if value > MAX_LOAD_LB:
            raise serializers.ValidationError(f"Load weight must be at most {MAX_LOAD_LB:,} lb.")
        return value

    def validate(self, attrs):
        o, d = attrs["origin"], attrs["destination"]
        if abs(o["lat"] - d["lat"]) < 1e-4 and abs(o["lon"] - d["lon"]) < 1e-4:
            raise serializers.ValidationError({"destination": ["Destination must differ from origin."]})
        return attrs


class TripHistorySerializer(serializers.Serializer):
    trip_ids = serializers.ListField(child=serializers.UUIDField(), max_length=500)
    search = serializers.CharField(required=False, allow_blank=True, default="", max_length=100)
    analyzed_from = serializers.DateField(required=False, allow_null=True, default=None)
    analyzed_to = serializers.DateField(required=False, allow_null=True, default=None)
    timezone = serializers.CharField(default="UTC", max_length=64, help_text="IANA zone the two dates are in.")
    risk = serializers.ChoiceField(choices=RISK_FILTERS, required=False, allow_blank=True, default="")
    recommended_route = serializers.ChoiceField(choices=list(ROUTE_IDS), required=False, allow_blank=True, default="")
    sort = serializers.ChoiceField(choices=list(SORTS), default="newest")
    page = serializers.IntegerField(min_value=1, default=1)
    page_size = serializers.IntegerField(min_value=1, max_value=50, default=10)

    def validate_timezone(self, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ValueError, OSError, KeyError) as exc:  # unknown zones raise a KeyError subclass
            raise serializers.ValidationError("Unknown timezone.") from exc
        return value

    def validate(self, attrs):
        start, end = attrs["analyzed_from"], attrs["analyzed_to"]
        for field, value in (("analyzed_from", start), ("analyzed_to", end)):
            if value and not date(2000, 1, 1) <= value <= date(2100, 1, 1):
                raise serializers.ValidationError({field: ["Enter a date between 2000 and 2100."]})
        if start and end and start > end:
            raise serializers.ValidationError({"analyzed_to": ["The end date must not be before the start date."]})
        return attrs


class GeocodeQuerySerializer(serializers.Serializer):
    q = serializers.CharField(min_length=3, max_length=200, trim_whitespace=True)


class ReverseGeocodeQuerySerializer(serializers.Serializer):
    lat = serializers.FloatField(min_value=-90, max_value=90)
    lon = serializers.FloatField(min_value=-180, max_value=180)


class AssistantChatSerializer(serializers.Serializer):
    message = serializers.CharField(max_length=settings.CHAT_MAX_MESSAGE_LENGTH, trim_whitespace=True)
    trip_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    route_id = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=10, help_text="Route the user is viewing."
    )
    conversation = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=60_000, help_text="Token from the previous reply."
    )
