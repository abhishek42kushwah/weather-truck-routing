"""Consistent error envelope: {"error": {"code", "message", "details"}}."""

import logging

from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

from routing.exceptions import ServiceError

logger = logging.getLogger(__name__)


def error_response(code: str, message: str, http_status: int, details=None) -> Response:
    return Response(
        {"error": {"code": code, "message": message, "details": details or {}}},
        status=http_status,
    )


def exception_handler(exc, context):
    if isinstance(exc, ServiceError):
        details = {k: v for k, v in exc.details.items() if k != "body"}
        return error_response(exc.code, exc.message, exc.status_code, details)
    if isinstance(exc, ValidationError):
        return error_response("validation_error", "Some fields are invalid.", status.HTTP_400_BAD_REQUEST, exc.detail)
    response = drf_exception_handler(exc, context)  # also converts Http404 / PermissionDenied
    if response is not None:
        code = exc.get_codes() if isinstance(exc, APIException) else None
        detail = response.data.get("detail", "") if isinstance(response.data, dict) else response.data
        return error_response(
            code if isinstance(code, str) else "not_found" if response.status_code == 404 else "error",
            str(detail),
            response.status_code,
        )
    logger.exception("unhandled error")
    return error_response("internal_error", "An unexpected error occurred.", status.HTTP_500_INTERNAL_SERVER_ERROR)
