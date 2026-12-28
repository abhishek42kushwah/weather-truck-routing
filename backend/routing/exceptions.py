"""Domain exceptions. Each maps to a stable error code in the API envelope."""


class ServiceError(Exception):
    status_code = 500
    code = "internal_error"

    def __init__(self, message: str, *, details: dict | None = None):
        super().__init__(message)
        self.message = message
        self.details = details or {}


class ExternalServiceError(ServiceError):
    """An upstream provider (routing, geocoding, weather) failed or timed out."""

    status_code = 502
    code = "upstream_unavailable"

    def __init__(self, provider: str, message: str, *, details: dict | None = None):
        super().__init__(f"{provider}: {message}", details={"provider": provider, **(details or {})})
        self.provider = provider


class NoRouteFoundError(ServiceError):
    status_code = 422
    code = "no_route"
