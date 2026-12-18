"""Groq adapter (fallback provider), OpenAI-compatible chat completions.

Docs checked 2026-12-18 (console.groq.com/docs):
    POST https://api.groq.com/openai/v1/chat/completions
    header Authorization: Bearer <key>
    body   model, messages [{role: system|user|assistant, content}], max_completion_tokens,
           response_format {type: json_schema, json_schema: {name, schema, strict: true}}
    reply  choices[0].message.content, choices[0].finish_reason ("stop", "length")

Strict structured outputs are supported on the production models
openai/gpt-oss-120b and openai/gpt-oss-20b; strict mode needs every property
required and additionalProperties false, which the Analyst schema already has.

Environment:
    GROQ_API_KEY          enables this provider
    MARGINX_GROQ_MODEL    default openai/gpt-oss-120b
"""

from __future__ import annotations

import os
from typing import Any

import httpx

from ._http import post_json
from .base import ProviderFailedError, ProviderReply, ProviderUnavailableError, Turn

DEFAULT_MODEL = "openai/gpt-oss-120b"
URL = "https://api.groq.com/openai/v1/chat/completions"


class GroqProvider:
    name = "groq"
    label = "Groq"

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._api_key = (api_key if api_key is not None else os.environ.get("GROQ_API_KEY", "")).strip()
        self.model = (model or os.environ.get("MARGINX_GROQ_MODEL", "")).strip() or DEFAULT_MODEL
        self._transport = transport

    def configured(self) -> bool:
        return bool(self._api_key)

    def generate(self, *, system: str, turns: list[Turn], schema: dict[str, Any], max_output_tokens: int) -> ProviderReply:
        if not self.configured():
            raise ProviderUnavailableError("Groq is not configured (no GROQ_API_KEY).")
        body = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}]
            + [{"role": turn.role, "content": turn.text} for turn in turns],
            "max_completion_tokens": max_output_tokens,
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "analyst_explanation", "schema": schema, "strict": True},
            },
        }
        data = post_json(
            label=self.label,
            url=URL,
            headers={"authorization": f"Bearer {self._api_key}", "content-type": "application/json"},
            body=body,
            transport=self._transport,
        )
        return self._parse(data)

    def _parse(self, data: dict[str, Any]) -> ProviderReply:
        choices = data.get("choices") or []
        if not choices or not isinstance(choices[0], dict):
            raise ProviderFailedError("Groq returned no answer.")
        choice = choices[0]
        text = (choice.get("message") or {}).get("content") or None
        reason = choice.get("finish_reason", "stop")
        model = data.get("model") or self.model
        if reason == "stop":
            return ProviderReply(text=text, finish="complete", model=model)
        if reason == "length":
            return ProviderReply(text=text, finish="truncated", model=model)
        if reason == "content_filter":
            return ProviderReply(text=None, finish="blocked", model=model)
        raise ProviderFailedError(f"Groq stopped unexpectedly ({reason}).")
