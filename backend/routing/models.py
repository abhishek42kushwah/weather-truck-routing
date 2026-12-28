import uuid

from django.db import models


class TripAnalysis(models.Model):
    """A completed analysis, persisted so results are shareable by URL and the heatmap
    endpoint can reuse the analysed corridor without recomputing routes."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    request = models.JSONField()
    result = models.JSONField()

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.request.get('origin', {}).get('label')} → {self.request.get('destination', {}).get('label')}"
