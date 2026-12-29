from datetime import datetime

from django.conf import settings
from rest_framework import serializers

from routing.services.checkpoints import ALLOWED_INTERVALS_MI, DEFAULT_INTERVAL_MI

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
