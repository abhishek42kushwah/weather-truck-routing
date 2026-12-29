"""Google Gemini adapter (Gemini Developer API, Interactions endpoint)."""

from __future__ import annotations

import logging
import time
from collections.abc import Sequence

from django.conf import settings
from google import genai

# The SDK raises these from interactions.create but doesn't export them publicly, so
# google-genai is pinned exactly in requirements.txt.
from google.genai._interactions import APIError, APITimeoutError
from google.genai.interactions import Interaction
from google.genai.types import HttpOptions, HttpRetryOptions

from routing.assistant.errors import AssistantBusy, AssistantFailed, AssistantTimeout, AssistantUnavailable
from routing.assistant.providers import TRUNCATED_NOTE, Turn

logger = logging.getLogger(__name__)

# Bad key, model or parameters: an operator has to fix it, so don't invite a retry.
_SETUP_STATUSES = {400, 401, 403, 404}
_OVERLOADED_STATUSES = {429, 503}
# Gemini counts hidden thinking towards its output cap. Around 800 tokens is common even at "low",
# so without this allowance answers are cut off mid-sentence.
THINKING_ALLOWANCE_TOKENS = 2000


class GeminiProvider:
    def __init__(self, client: genai.Client | None = None):
        self._client = client
        if client is None and settings.GEMINI_ENABLED and settings.GEMINI_API_KEY:
            self._client = genai.Client(
                api_key=settings.GEMINI_API_KEY,
                vertexai=False,  # a stray GOOGLE_GENAI_* variable must not redirect trip data
                http_options=HttpOptions(
                    timeout=int(settings.GEMINI_TIMEOUT_SECONDS * 1000),
                    # No SDK retries: it sleeps for any Retry-After the server sends, without a cap,
                    # which would hold a worker thread long past the timeout. The user can retry.
                    retry_options=HttpRetryOptions(attempts=1),
                ),
            )

    @property
    def configured(self) -> bool:
        return self._client is not None

    def complete(self, *, system: str, context: str, turns: Sequence[Turn]) -> str:
        if self._client is None:
            raise AssistantUnavailable
        generation_config = {"max_output_tokens": settings.GEMINI_MAX_OUTPUT_TOKENS + THINKING_ALLOWANCE_TOKENS}
        if settings.GEMINI_THINKING_LEVEL:
            generation_config["thinking_level"] = settings.GEMINI_THINKING_LEVEL
        started = time.monotonic()
        try:
            interaction = self._client.interactions.create(
                model=settings.GEMINI_MODEL,
                system_instruction=system,
                input=_steps(context, turns),
                generation_config=generation_config,
                store=False,  # the conversation is resent from our signed token, never kept by Google
            )
        except APITimeoutError as exc:
            _log_failure(exc)
            raise AssistantTimeout from exc
        except APIError as exc:
            status = exc.status_code
            _log_failure(exc, logging.ERROR if status in _SETUP_STATUSES else logging.WARNING)
            if status in _SETUP_STATUSES:
                raise AssistantUnavailable(
                    "RouteSafe Assistant is not available: its AI provider is not set up correctly."
                ) from exc
            if status in _OVERLOADED_STATUSES:
                raise AssistantBusy from exc
            if status == 504:
                raise AssistantTimeout from exc
            raise AssistantFailed from exc

        if not isinstance(interaction, Interaction):  # the SDK passes unexpected JSON through unparsed
            logger.warning("assistant provider error", extra={"error": "UnexpectedResponse"})
            raise AssistantFailed
        usage = interaction.usage
        logger.info(
            "assistant reply",
            extra={
                "model": settings.GEMINI_MODEL,
                "status": interaction.status,
                "elapsed_ms": round((time.monotonic() - started) * 1000),
                "input_tokens": getattr(usage, "total_input_tokens", None),
                "thinking_tokens": getattr(usage, "total_thought_tokens", None),
                "output_tokens": getattr(usage, "total_output_tokens", None),
            },
        )
        text = (interaction.output_text or "").strip()
        # "incomplete" is the token limit. It can be spent entirely on thinking, which leaves no text.
        if not text or interaction.status not in ("completed", "incomplete"):
            raise AssistantFailed
        return text + TRUNCATED_NOTE if interaction.status == "incomplete" else text


def _steps(context: str, turns: Sequence[Turn]) -> list[dict]:
    """The conversation as Interactions steps, with the trip data at the start of the first one."""
    steps = [
        {
            "type": "user_input" if t.role == "user" else "model_output",
            "content": [{"type": "text", "text": t.text}],
        }
        for t in turns
    ]
    steps[0]["content"].insert(0, {"type": "text", "text": context})
    return steps


def _log_failure(exc: APIError, level: int = logging.WARNING) -> None:
    # Type and status only: messages can echo request content.
    logger.log(level, "assistant provider error", extra={"error": type(exc).__name__, "status": exc.status_code})
