"""The interface every AI provider adapter implements.

The Analyst service only talks to this interface. Adapters turn it into one
provider's HTTP API and map that provider's results and errors onto the types
below, so the fact catalogue, grounding check, retry and fallback logic never
see a provider-specific detail.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal, Protocol, runtime_checkable

__all__ = [
    "Finish",
    "Provider",
    "ProviderError",
    "ProviderFailedError",
    "ProviderReply",
    "ProviderUnavailableError",
    "Turn",
]

Finish = Literal["complete", "truncated", "blocked"]


@dataclass(frozen=True)
class Turn:
    """One message of the conversation, provider-neutral."""

    role: Literal["user", "assistant"]
    text: str


@dataclass(frozen=True)
class ProviderReply:
    """What a provider returned.

    finish:
        complete   the model finished normally; ``text`` holds its answer
        truncated  the output limit cut the answer off
        blocked    the provider's safety system declined or blocked the answer
    """

    text: str | None
    finish: Finish
    model: str


class ProviderError(RuntimeError):
    """Base class for provider errors. Messages are safe to log: never include keys."""


class ProviderUnavailableError(ProviderError):
    """Not configured, or the provider rejected the credentials (401/403)."""


class ProviderFailedError(ProviderError):
    """The request failed: rate limit, server error, timeout, network, or a rejected request.

    ``retryable`` marks failures that usually pass on a second try a moment
    later (rate limit, 5xx, timeout, network, a malformed structured answer).
    """

    def __init__(self, message: str, *, retryable: bool = False) -> None:
        super().__init__(message)
        self.retryable = retryable


@runtime_checkable
class Provider(Protocol):
    name: str  # stable id, e.g. "gemini"
    label: str  # for people, e.g. "Google Gemini"
    model: str

    def configured(self) -> bool:
        """True when credentials are present. Must not make a network call."""
        ...

    def generate(
        self,
        *,
        system: str,
        turns: list[Turn],
        schema: dict[str, Any],
        max_output_tokens: int,
    ) -> ProviderReply:
        """One request. Raises ProviderUnavailableError or ProviderFailedError."""
        ...
