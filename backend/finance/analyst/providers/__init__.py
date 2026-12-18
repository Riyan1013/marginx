"""AI provider adapters for the Analyst: Gemini (primary), Groq (fallback), Mock (tests)."""

from .base import (
    Provider,
    ProviderError,
    ProviderFailedError,
    ProviderReply,
    ProviderUnavailableError,
    Turn,
)
from .gemini import GeminiProvider
from .groq import GroqProvider

__all__ = [
    "GeminiProvider",
    "GroqProvider",
    "Provider",
    "ProviderError",
    "ProviderFailedError",
    "ProviderReply",
    "ProviderUnavailableError",
    "Turn",
    "default_providers",
]


def default_providers() -> list[Provider]:
    """Providers in fallback order, configured from the environment."""
    return [GeminiProvider(), GroqProvider()]
