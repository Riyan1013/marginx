"""Provider adapter tests: request shape, result mapping and error mapping.

httpx.MockTransport answers every request, so no test touches the network or
needs a real key. The request formats follow the providers' REST docs as
checked on 2026-12-18 (see the adapter module docstrings).
"""

import json

import httpx
import pytest

from finance.analyst.providers import (
    GeminiProvider,
    GroqProvider,
    ProviderFailedError,
    ProviderUnavailableError,
    Turn,
)
from finance.analyst.service import OUTPUT_SCHEMA

KEY = "test-key-not-real"
TURNS = [Turn("user", "facts..."), Turn("assistant", '{"headline": "x"}'), Turn("user", "fix it")]
ANSWER = '{"headline": "h", "sections": []}'


class Recorder:
    """A MockTransport handler that records requests and replies as scripted."""

    def __init__(self, status=200, body=None, error=None):
        self.status, self.body, self.error = status, body, error
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.error is not None:
            raise self.error
        if isinstance(self.body, str):
            return httpx.Response(self.status, text=self.body)
        return httpx.Response(self.status, json=self.body if self.body is not None else {})

    @property
    def json(self):
        return json.loads(self.requests[-1].content)


def make(cls, recorder, **kwargs):
    return cls(api_key=KEY, transport=httpx.MockTransport(recorder), **kwargs)


def run(provider):
    return provider.generate(system="SYSTEM", turns=TURNS, schema=OUTPUT_SCHEMA, max_output_tokens=1234)


def gemini_body(text=ANSWER, reason="STOP", **extra):
    return {"candidates": [{"content": {"role": "model", "parts": [{"text": text}]}, "finishReason": reason}], **extra}


def groq_body(text=ANSWER, reason="stop", model="openai/gpt-oss-120b"):
    return {"model": model, "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": reason}]}


# ---------------------------------------------------------------- configuration


def test_configuration_from_environment(monkeypatch):
    for name in ("GEMINI_API_KEY", "GROQ_API_KEY", "MARGINX_GEMINI_MODEL", "MARGINX_GROQ_MODEL"):
        monkeypatch.delenv(name, raising=False)
    assert not GeminiProvider().configured() and not GroqProvider().configured()
    monkeypatch.setenv("GEMINI_API_KEY", "  ")
    assert not GeminiProvider().configured()  # blank counts as missing
    monkeypatch.setenv("GEMINI_API_KEY", KEY)
    monkeypatch.setenv("GROQ_API_KEY", KEY)
    monkeypatch.setenv("MARGINX_GEMINI_MODEL", "gemini-custom")
    monkeypatch.setenv("MARGINX_GROQ_MODEL", "openai/gpt-oss-20b")
    assert GeminiProvider().configured() and GroqProvider().configured()
    assert (GeminiProvider().model, GroqProvider().model) == ("gemini-custom", "openai/gpt-oss-20b")


@pytest.mark.parametrize("cls", [GeminiProvider, GroqProvider])
def test_unconfigured_provider_makes_no_request(cls):
    recorder = Recorder()
    provider = cls(api_key="", transport=httpx.MockTransport(recorder))
    with pytest.raises(ProviderUnavailableError):
        run(provider)
    assert recorder.requests == []


# ---------------------------------------------------------------- Gemini


def test_gemini_request_shape():
    recorder = Recorder(body=gemini_body())
    run(make(GeminiProvider, recorder, model="gemini-test"))
    request = recorder.requests[0]
    assert request.method == "POST"
    assert str(request.url) == "https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent"
    assert request.headers["x-goog-api-key"] == KEY
    assert "key=" not in str(request.url)  # key goes in a header, never the URL
    body = recorder.json
    assert body["systemInstruction"] == {"parts": [{"text": "SYSTEM"}]}
    assert body["contents"] == [
        {"role": "user", "parts": [{"text": "facts..."}]},
        {"role": "model", "parts": [{"text": '{"headline": "x"}'}]},
        {"role": "user", "parts": [{"text": "fix it"}]},
    ]
    assert body["generationConfig"] == {
        "responseMimeType": "application/json",
        "responseJsonSchema": OUTPUT_SCHEMA,
        "maxOutputTokens": 1234,
        "thinkingConfig": {"thinkingLevel": "LOW"},
    }


def test_gemini_complete_answer():
    recorder = Recorder(body=gemini_body(modelVersion="gemini-test-001"))
    result = run(make(GeminiProvider, recorder, model="gemini-test"))
    assert (result.text, result.finish, result.model) == (ANSWER, "complete", "gemini-test-001")


def test_gemini_joins_parts_and_skips_thoughts():
    body = {"candidates": [{"finishReason": "STOP", "content": {"parts": [
        {"text": "thinking...", "thought": True}, {"text": '{"headline": '}, {"text": '"h", "sections": []}'},
    ]}}]}
    assert run(make(GeminiProvider, Recorder(body=body))).text == ANSWER


@pytest.mark.parametrize(
    ("body", "finish"),
    [
        (gemini_body(reason="MAX_TOKENS"), "truncated"),
        (gemini_body(reason="SAFETY"), "blocked"),
        (gemini_body(reason="PROHIBITED_CONTENT"), "blocked"),
        (gemini_body(reason="RECITATION"), "blocked"),
        ({"promptFeedback": {"blockReason": "SAFETY"}}, "blocked"),
    ],
)
def test_gemini_finish_mapping(body, finish):
    assert run(make(GeminiProvider, Recorder(body=body))).finish == finish


@pytest.mark.parametrize("body", [{}, {"candidates": []}, gemini_body(reason="MALFORMED_RESPONSE"), gemini_body(reason="OTHER")])
def test_gemini_unusable_responses_fail(body):
    with pytest.raises(ProviderFailedError):
        run(make(GeminiProvider, Recorder(body=body)))


# ---------------------------------------------------------------- Groq


def test_groq_request_shape():
    recorder = Recorder(body=groq_body())
    run(make(GroqProvider, recorder, model="openai/gpt-oss-120b"))
    request = recorder.requests[0]
    assert request.method == "POST"
    assert str(request.url) == "https://api.groq.com/openai/v1/chat/completions"
    assert request.headers["authorization"] == f"Bearer {KEY}"
    body = recorder.json
    assert body["model"] == "openai/gpt-oss-120b"
    assert body["messages"] == [
        {"role": "system", "content": "SYSTEM"},
        {"role": "user", "content": "facts..."},
        {"role": "assistant", "content": '{"headline": "x"}'},
        {"role": "user", "content": "fix it"},
    ]
    assert body["max_completion_tokens"] == 1234
    assert "max_tokens" not in body  # deprecated on Groq
    assert body["response_format"] == {
        "type": "json_schema",
        "json_schema": {"name": "analyst_explanation", "schema": OUTPUT_SCHEMA, "strict": True},
    }


def test_groq_schema_meets_strict_mode_rules():
    """Strict mode needs every property required and additionalProperties false at every object."""

    def check(node):
        if node.get("type") == "object":
            assert node["additionalProperties"] is False
            assert sorted(node["required"]) == sorted(node["properties"])
            for child in node["properties"].values():
                check(child)
        if node.get("type") == "array":
            check(node["items"])

    check(OUTPUT_SCHEMA)


@pytest.mark.parametrize(
    ("reason", "finish", "text"),
    [("stop", "complete", ANSWER), ("length", "truncated", ANSWER), ("content_filter", "blocked", None)],
)
def test_groq_finish_mapping(reason, finish, text):
    result = run(make(GroqProvider, Recorder(body=groq_body(reason=reason, model="openai/gpt-oss-120b"))))
    assert (result.finish, result.text, result.model) == (finish, text, "openai/gpt-oss-120b")


@pytest.mark.parametrize("body", [{}, {"choices": []}, groq_body(reason="tool_calls")])
def test_groq_unusable_responses_fail(body):
    with pytest.raises(ProviderFailedError):
        run(make(GroqProvider, Recorder(body=body)))


# ---------------------------------------------------------------- errors (both adapters)

PROVIDERS = [GeminiProvider, GroqProvider]


@pytest.mark.parametrize("cls", PROVIDERS)
@pytest.mark.parametrize("status", [401, 403])
def test_rejected_key_is_unavailable(cls, status):
    with pytest.raises(ProviderUnavailableError, match=str(status)):
        run(make(cls, Recorder(status=status, body={"error": {"message": f"bad key {KEY}"}})))


@pytest.mark.parametrize("cls", PROVIDERS)
@pytest.mark.parametrize("status", [400, 404, 413, 422, 429, 498, 500, 502, 503])
def test_other_http_errors_fail(cls, status):
    with pytest.raises(ProviderFailedError, match=str(status)):
        run(make(cls, Recorder(status=status, body={"error": {"message": "nope"}})))


@pytest.mark.parametrize("cls", PROVIDERS)
@pytest.mark.parametrize(
    "error",
    [
        httpx.ReadTimeout("slow"),
        httpx.ConnectTimeout("slow"),
        httpx.ConnectError("down"),
        httpx.RemoteProtocolError("broken"),
    ],
)
def test_network_errors_fail(cls, error):
    with pytest.raises(ProviderFailedError):
        run(make(cls, Recorder(error=error)))


@pytest.mark.parametrize("cls", PROVIDERS)
@pytest.mark.parametrize("body", ["<html>gateway</html>", "[1, 2]"])
def test_non_object_responses_fail(cls, body):
    with pytest.raises(ProviderFailedError):
        run(make(cls, Recorder(body=body)))


@pytest.mark.parametrize("cls", PROVIDERS)
def test_error_messages_never_contain_the_key(cls):
    for status in (401, 429, 500):
        with pytest.raises((ProviderFailedError, ProviderUnavailableError)) as caught:
            run(make(cls, Recorder(status=status, body={"error": {"message": f"echo {KEY}"}})))
        assert KEY not in str(caught.value)
