"""Shared HTTP session for provider calls: timeouts, bounded retries, uniform errors."""

from __future__ import annotations

import logging
import time
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import requests
from django.conf import settings
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from routing.exceptions import ExternalServiceError

logger = logging.getLogger(__name__)

_session: requests.Session | None = None


def get_session() -> requests.Session:
    global _session
    if _session is None:
        retry = Retry(
            total=2,
            connect=2,
            read=1,
            backoff_factor=0.6,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=frozenset({"GET", "POST"}),
            # A provider can ask for hours; that sleep would ignore our timeout and pin a worker thread.
            respect_retry_after_header=False,
            raise_on_status=False,
        )
        adapter = HTTPAdapter(max_retries=retry, pool_connections=8, pool_maxsize=16)
        session = requests.Session()
        session.mount("https://", adapter)
        session.mount("http://", adapter)
        session.headers["User-Agent"] = settings.HTTP_USER_AGENT
        _session = session
    return _session


@contextmanager
def parsing(provider: str) -> Iterator[None]:
    """Reports a provider response of unexpected shape as an upstream failure, not a 500."""
    try:
        yield
    except (KeyError, IndexError, TypeError, ValueError, AttributeError) as exc:
        logger.warning("malformed provider response", extra={"provider": provider, "error": repr(exc)})
        raise ExternalServiceError(provider, "returned an unexpected response") from exc


def request_json(
    provider: str,
    method: str,
    url: str,
    *,
    params: dict[str, Any] | None = None,
    json: Any = None,
    timeout: float | None = None,
) -> Any:
    """Performs a request and returns parsed JSON, raising ExternalServiceError on failure.

    Non-2xx responses with a JSON body are returned to the caller only when the provider
    uses them to describe a domain outcome; callers opt in by catching ExternalServiceError
    and inspecting `details["status"]` / `details["body"]`.
    """
    started = time.monotonic()
    try:
        response = get_session().request(
            method,
            url,
            params=params,
            json=json,
            timeout=timeout or settings.HTTP_TIMEOUT_SECONDS,
        )
    except requests.Timeout as exc:
        logger.warning("provider timeout", extra={"provider": provider, "url": url})
        raise ExternalServiceError(provider, "request timed out") from exc
    except requests.RequestException as exc:
        # str(exc) contains the full URL, including any API key in the query string.
        logger.warning("provider unreachable", extra={"provider": provider, "error": type(exc).__name__})
        raise ExternalServiceError(provider, "service unreachable") from exc

    elapsed_ms = round((time.monotonic() - started) * 1000)
    try:
        body = response.json()
    except ValueError:
        body = None

    if not response.ok:
        logger.warning(
            "provider error",
            extra={"provider": provider, "status": response.status_code, "elapsed_ms": elapsed_ms},
        )
        limited = response.status_code == 429
        raise ExternalServiceError(
            provider,
            "rate limit reached, try again in a minute" if limited else f"returned HTTP {response.status_code}",
            details={"status": response.status_code, "body": body},
        )
    if body is None:
        raise ExternalServiceError(provider, "returned a non-JSON response")

    logger.info("provider call", extra={"provider": provider, "elapsed_ms": elapsed_ms})
    return body
