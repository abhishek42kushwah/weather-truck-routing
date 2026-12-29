from django.urls import path

from routing import views

urlpatterns = [
    path("health/", views.health, name="health"),
    path("trips/analyze/", views.analyze, name="trip-analyze"),
    path("trips/history/", views.trip_history, name="trip-history"),
    path("trips/<uuid:analysis_id>/", views.trip_detail, name="trip-detail"),
    path("trips/<uuid:analysis_id>/heatmap/", views.trip_heatmap, name="trip-heatmap"),
    path("assistant/", views.assistant_status, name="assistant-status"),
    path("assistant/chat/", views.assistant_chat, name="assistant-chat"),
    path("geocode/", views.geocode, name="geocode"),
    path("geocode/reverse/", views.reverse_geocode, name="reverse-geocode"),
]
