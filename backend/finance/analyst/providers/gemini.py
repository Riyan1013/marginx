"""Google Gemini adapter (primary provider), REST generateContent.

Docs checked 2026-12-18 (ai.google.dev, now served from aistudio.google.com/docs):
    POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
    header x-goog-api-key
    body   systemInstruction {parts:[{text}]}, contents [{role: user|model, parts:[{text}]}],
           generationConfig {responseMimeType: application/json, responseJsonSchema, maxOutputTokens,
                             thinkingConfig {thinkingLevel}}
    reply  candidates[0].content.parts[].text, candidates[0].finishReason,
           promptFeedback.blockReason (no candidates when set)

Live-checked 2026-12-18: ``responseJsonSchema`` is accepted. With the full
Analyst prompt, gemini-3.8-flash took about two minutes even at thinkingLevel
LOW (past the 60 s timeout); gemini-3.5-flash-lite answered in about two
seconds and passed the grounding check, so it is the default. MINIMAL thinking
returned 400 on gemini-3.8-flash.

Environment:
    GEMINI_API_KEY          enables this provider
    MARGINX_GEMINI_MODEL    default gemini-3.5-flash-lite (listed "Stable" on the models page)
"""

from __future__ import annotations

import os
from typing import Any

import httpx

from ._http import post_json
from .base import ProviderFailedError, ProviderReply, ProviderUnavailableError, Turn

DEFAULT_MODEL = "gemini-3.5-flash-lite"
# Explanations need little reasoning; keep latency low (live test 2026-12-18).
# Docs recommend thinkingLevel for Gemini 3+.
THINKING_LEVEL = "LOW"
BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"

_BLOCKED = {
    "SAFETY",
    "RECITATION",
    "LANGUAGE",
    "BLOCKLIST",
    "PROHIBITED_CONTENT",
    "SPII",
}


class GeminiProvider:
    name = "gemini"
    label = "Google Gemini"

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._api_key = (api_key if api_key is not None else os.environ.get("GEMINI_API_KEY", "")).strip()
        self.model = (model or os.environ.get("MARGINX_GEMINI_MODEL", "")).strip() or DEFAULT_MODEL
        self._transport = transport

    def configured(self) -> bool:
        return bool(self._api_key)

    def generate(self, *, system: str, turns: list[Turn], schema: dict[str, Any], max_output_tokens: int) -> ProviderReply:
        if not self.configured():
            raise ProviderUnavailableError("Google Gemini is not configured (no GEMINI_API_KEY).")
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [
                {"role": "model" if turn.role == "assistant" else "user", "parts": [{"text": turn.text}]}
                for turn in turns
            ],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseJsonSchema": schema,
                "maxOutputTokens": max_output_tokens,
                "thinkingConfig": {"thinkingLevel": THINKING_LEVEL},
            },
        }
        data = post_json(
            label=self.label,
            url=f"{BASE_URL}/{self.model}:generateContent",
            headers={"x-goog-api-key": self._api_key, "content-type": "application/json"},
            body=body,
            transport=self._transport,
        )
        return self._parse(data)

    def _parse(self, data: dict[str, Any]) -> ProviderReply:
        feedback = data.get("promptFeedback") or {}
        if feedback.get("blockReason"):
            return ProviderReply(text=None, finish="blocked", model=self.model)
        candidates = data.get("candidates") or []
        if not candidates or not isinstance(candidates[0], dict):
            raise ProviderFailedError("Google Gemini returned no answer.")
        candidate = candidates[0]
        reason = candidate.get("finishReason", "STOP")
        if reason in _BLOCKED:
            return ProviderReply(text=None, finish="blocked", model=self.model)
        parts = (candidate.get("content") or {}).get("parts") or []
        # Skip thought parts if a model returns them; keep only answer text.
        text = "".join(part.get("text", "") for part in parts if isinstance(part, dict) and not part.get("thought"))
        if reason == "MAX_TOKENS":
            return ProviderReply(text=text or None, finish="truncated", model=self.model)
        if reason != "STOP":
            raise ProviderFailedError(f"Google Gemini stopped unexpectedly ({reason}).")
        return ProviderReply(text=text or None, finish="complete", model=data.get("modelVersion") or self.model)
