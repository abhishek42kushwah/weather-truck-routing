"""Assistant failures, mapped to stable API error codes by routing.api_errors."""

from routing.exceptions import ServiceError


class AssistantUnavailable(ServiceError):
    """No usable AI provider: missing, misconfigured or rejected credentials/model."""

    status_code = 503
    code = "assistant_unavailable"

    def __init__(self, message: str = "RouteSafe Assistant is not available: no AI provider is configured."):
        super().__init__(message)


class AssistantBusy(ServiceError):
    status_code = 503
    code = "assistant_busy"

    def __init__(self):
        super().__init__("The assistant is busy right now. Please try again in a moment.")


class AssistantTimeout(ServiceError):
    status_code = 504
    code = "assistant_timeout"

    def __init__(self):
        super().__init__("The assistant took too long to answer. Please try again.")


class AssistantFailed(ServiceError):
    status_code = 502
    code = "assistant_error"

    def __init__(self):
        super().__init__("The assistant could not answer because the AI provider had a problem. Please try again.")


class AssistantRefused(ServiceError):
    status_code = 422
    code = "assistant_refused"

    def __init__(self):
        super().__init__("The assistant can't answer that. Try asking about your trip, its weather or its routes.")


class AssistantQuotaReached(ServiceError):
    status_code = 429
    code = "assistant_quota"

    def __init__(self):
        super().__init__("The assistant has reached its daily limit. Please try again tomorrow.")
