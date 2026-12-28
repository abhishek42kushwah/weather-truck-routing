from django.urls import path

from routing import views

urlpatterns = [
    path("health/", views.health, name="health"),
    path("trips/analyze/", views.analyze, name="trip-analyze"),
    path("trips/<uuid:analysis_id>/", views.trip_detail, name="trip-detail"),
    path("trips/<uuid:analysis_id>/heatmap/", views.trip_heatmap, name="trip-heatmap"),
    path("geocode/", views.geocode, name="geocode"),
    path("geocode/reverse/", views.reverse_geocode, name="reverse-geocode"),
]
