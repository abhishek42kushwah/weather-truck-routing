"""One chat exchange: saved trip + conversation so far + question -> answer.

The conversation lives in a signed token the client sends back, not in the database. The signature
means a client can't forge earlier assistant replies, and the token only works for its own trip.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from datetime import UTC, datetime

from django.conf import settings
from django.core import signing
from django.core.cache import cache

from routing.assistant import prompt
from routing.assistant.context import build_trip_context, render
from routing.assistant.errors import AssistantBusy, AssistantQuotaReached, AssistantUnavailable
from routing.assistant.providers import Turn, get_provider
from routing.models import TripAnalysis

MAX_EXCHANGES = 6  # earlier questions and answers kept for follow-ups
CONVERSATION_MAX_AGE_SECONDS = 12 * 60 * 60
_SALT = "routing.assistant.conversation"

# Chats wait on a slow provider. Capping them leaves worker threads free for trip analysis.
_slots = threading.BoundedSemaphore(settings.AI_MAX_CONCURRENT)


@dataclass(frozen=True)
class ChatReply:
    text: str
    conversation: str
    conversation_expired: bool = False  # earlier messages were too old to use


def is_available() -> bool:
    provider = get_provider()
    return provider is not None and provider.configured


def chat(message: str, trip: TripAnalysis | None, conversation: str = "", viewing_route: str = "") -> ChatReply:
    if not is_available():
        raise AssistantUnavailable
    trip_id = str(trip.id) if trip else None
    history, expired = _load(conversation, trip_id)
    if trip and viewing_route not in {r["id"] for r in trip.result["routes"]}:
        viewing_route = ""
    turns = [Turn(role, text) for q, a in history for role, text in (("user", q), ("assistant", a))]
    turns.append(Turn("user", prompt.question(message, viewing_route if trip else None)))
    context = prompt.context_message(render(build_trip_context(trip)) if trip else None)

    if not _slots.acquire(blocking=False):
        raise AssistantBusy
    try:
        _count_against_daily_limit()
        text = get_provider().complete(system=prompt.SYSTEM_PROMPT, context=context, turns=turns)
    finally:
        _slots.release()
    return ChatReply(text, _dump(trip_id, [*history, (message, text)]), expired)


def _count_against_daily_limit() -> None:
    """A ceiling on spend that holds even if a caller evades the per-IP throttle."""
    key = f"assistant:calls:{datetime.now(UTC):%Y%m%d}"
    cache.add(key, 0, 25 * 60 * 60)
    if cache.incr(key) > settings.AI_DAILY_LIMIT:
        raise AssistantQuotaReached


def _dump(trip_id: str | None, history: list[tuple[str, str]]) -> str:
    return signing.dumps({"trip": trip_id, "turns": history[-MAX_EXCHANGES:]}, salt=_SALT, compress=True)


def _load(token: str, trip_id: str | None) -> tuple[list[tuple[str, str]], bool]:
    """Earlier exchanges and whether they expired. There are none if the token is altered, expired
    or from another trip."""
    if not token:
        return [], False
    try:
        data = signing.loads(token, salt=_SALT, max_age=CONVERSATION_MAX_AGE_SECONDS)
    except signing.SignatureExpired:
        return [], True
    except signing.BadSignature:
        return [], False
    return ([(q, a) for q, a in data["turns"]] if data["trip"] == trip_id else []), False
