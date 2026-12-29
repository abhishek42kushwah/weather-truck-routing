"""AI provider adapters. Nothing here knows about trips, routes or weather.

To add a provider, implement `ChatProvider`, register it in `PROVIDERS` and select it with
AI_PROVIDER. Adapters translate every SDK failure into an error from `errors.py`, so provider
details never reach the client.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal, Protocol

import anthropic
from django.conf import settings

from routing.assistant.errors import (
    AssistantBusy,
    AssistantFailed,
    AssistantRefused,
    AssistantTimeout,
    AssistantUnavailable,
)

logger = logging.getLogger(__name__)

TRUNCATED_NOTE = "\n\n*(This answer was cut short. Ask a narrower question for the rest.)*"


@dataclass(frozen=True)
class Turn:
    role: Literal["user", "assistant"]
    text: str


class ChatProvider(Protocol):
    @property
    def configured(self) -> bool: ...

    def complete(self, *, system: str, context: str, turns: Sequence[Turn]) -> str:
        """Answers the last turn. `system` is trusted; `context` and `turns` are not."""
        ...


class AnthropicProvider:
    def __init__(self, client: anthropic.Anthropic | None = None):
        # The SDK resolves credentials itself (ANTHROPIC_API_KEY, or an `ant auth login` profile).
        try:
            self._client = client or anthropic.Anthropic(timeout=settings.AI_TIMEOUT_SECONDS, max_retries=1)
        except anthropic.AnthropicError as exc:  # e.g. an unreadable login profile
            self._log_failure(exc, logging.ERROR)
            self._client = None

    @property
    def configured(self) -> bool:
        c = self._client
        return c is not None and bool(c.api_key or c.auth_token or c.credentials)

    def complete(self, *, system: str, context: str, turns: Sequence[Turn]) -> str:
        if self._client is None:
            raise AssistantUnavailable
        options = {}
        if settings.AI_EFFORT:
            options["output_config"] = {"effort": settings.AI_EFFORT}
        if settings.AI_REFUSAL_FALLBACK:
            options["betas"] = ["server-side-fallback-2026-07-01"]
            options["fallbacks"] = "default"
        started = time.monotonic()
        try:
            response = self._client.beta.messages.create(
                model=settings.AI_MODEL,
                max_tokens=settings.AI_MAX_TOKENS,
                system=system,
                messages=[
                    # Same bytes on every turn of a conversation, so follow-ups read it from cache.
                    {
                        "role": "user",
                        "content": [{"type": "text", "text": context, "cache_control": {"type": "ephemeral"}}],
                    },
                    *({"role": t.role, "content": t.text} for t in turns),
                ],
                **options,
            )
        except anthropic.APITimeoutError as exc:
            self._log_failure(exc)
            raise AssistantTimeout from exc
        except (anthropic.RateLimitError, anthropic.OverloadedError) as exc:
            self._log_failure(exc)
            raise AssistantBusy from exc
        except (
            anthropic.BadRequestError,
            anthropic.AuthenticationError,
            anthropic.PaymentRequiredError,
            anthropic.PermissionDeniedError,
            anthropic.NotFoundError,
            anthropic.CredentialsError,
        ) as exc:
            # Wrong key, model or parameters: an operator has to fix it, so don't invite a retry.
            self._log_failure(exc, logging.ERROR)
            raise AssistantUnavailable(
                "RouteSafe Assistant is not available: its AI provider is not set up correctly."
            ) from exc
        except anthropic.AnthropicError as exc:
            self._log_failure(exc)
            raise AssistantFailed from exc

        usage = response.usage
        logger.info(
            "assistant reply",
            extra={
                "model": response.model,
                "stop_reason": response.stop_reason,
                "elapsed_ms": round((time.monotonic() - started) * 1000),
                "input_tokens": usage.input_tokens,
                "cache_read_tokens": usage.cache_read_input_tokens,
                "output_tokens": usage.output_tokens,
            },
        )
        if response.stop_reason == "refusal":
            raise AssistantRefused
        text = "".join(block.text for block in response.content if block.type == "text").strip()
        if not text:
            raise AssistantFailed
        if response.stop_reason == "max_tokens":
            text += TRUNCATED_NOTE
        return text

    @staticmethod
    def _log_failure(exc: Exception, level: int = logging.WARNING) -> None:
        # Type, status and request id only: messages can echo request content.
        logger.log(
            level,
            "assistant provider error",
            extra={
                "error": type(exc).__name__,
                "status": getattr(exc, "status_code", None),
                "request_id": getattr(exc, "request_id", None),
            },
        )


def _gemini() -> ChatProvider:
    from routing.assistant.gemini import GeminiProvider  # loaded only when it is selected

    return GeminiProvider()


PROVIDERS: dict[str, Callable[[], ChatProvider]] = {"anthropic": AnthropicProvider, "gemini": _gemini}


@lru_cache(maxsize=1)
def get_provider() -> ChatProvider | None:
    """The configured provider, or None when the assistant is switched off."""
    if not settings.AI_PROVIDER:
        return None
    factory = PROVIDERS.get(settings.AI_PROVIDER)
    if factory is None:
        logger.error("unknown AI_PROVIDER", extra={"provider": settings.AI_PROVIDER})
        return None
    return factory()
