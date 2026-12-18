"""Temporary provider failures: which ones are retried, and the one retry per request."""

import httpx
import pytest

from finance.analyst import service
from finance.analyst.providers import GeminiProvider, GroqProvider, ProviderFailedError
from finance.analyst.providers.mock import MockProvider, reply
from finance.analyst.service import AnalystFailedError, explain

from test_analyst import GOOD_ANSWER, request_model
from test_analyst_providers import KEY, Recorder, make, run


@pytest.fixture(autouse=True)
def no_wait(monkeypatch):
    monkeypatch.setattr(service, "TRANSIENT_RETRY_DELAY_SECONDS", 0)


@pytest.mark.parametrize("cls", [GeminiProvider, GroqProvider])
@pytest.mark.parametrize(
    ("recorder", "retryable"),
    [
        (Recorder(status=429, body={}), True),
        (Recorder(status=500, body={}), True),
        (Recorder(status=503, body={}), True),
        (Recorder(error=httpx.ReadTimeout("slow")), True),
        (Recorder(error=httpx.ConnectError("down")), True),
        (Recorder(status=400, body={"error": {"code": "json_validate_failed", "message": "bad json"}}), True),
        (Recorder(status=400, body={"error": {"code": "invalid_request_error", "message": "bad"}}), False),
        (Recorder(status=404, body={}), False),
    ],
)
def test_which_failures_are_retryable(cls, recorder, retryable):
    with pytest.raises(ProviderFailedError) as caught:
        run(make(cls, recorder))
    assert caught.value.retryable is retryable
    assert KEY not in str(caught.value)


def test_groq_malformed_answer_message():
    recorder = Recorder(status=400, body={"error": {"code": "json_validate_failed", "message": "secret-ish detail"}})
    with pytest.raises(ProviderFailedError, match="did not match the required format") as caught:
        run(make(GroqProvider, recorder))
    assert "secret-ish" not in str(caught.value)  # never echo the response body


def test_a_temporary_failure_is_retried_once_on_the_same_provider():
    gemini = MockProvider(ProviderFailedError("Google Gemini returned an error (503).", retryable=True), reply(GOOD_ANSWER))
    result = explain(request_model(), providers=[gemini])
    assert len(gemini.calls) == 2
    assert result.fallback_used is False


def test_two_temporary_failures_fall_back_to_the_next_provider():
    gemini = MockProvider(
        ProviderFailedError("Google Gemini returned an error (503).", retryable=True),
        ProviderFailedError("Google Gemini returned an error (503).", retryable=True),
    )
    groq = MockProvider(reply(GOOD_ANSWER), name="groq", label="Groq")
    result = explain(request_model(), providers=[gemini, groq])
    assert len(gemini.calls) == 2 and len(groq.calls) == 1
    assert result.fallback_used is True


def test_a_permanent_failure_is_not_retried():
    gemini = MockProvider(ProviderFailedError("Google Gemini returned an error (404)."))
    with pytest.raises(AnalystFailedError, match="could not be reached"):
        explain(request_model(), providers=[gemini])
    assert len(gemini.calls) == 1


def test_failures_are_logged_without_keys(caplog):
    gemini = MockProvider(
        ProviderFailedError("Google Gemini rate limit reached (429).", retryable=True),
        ProviderFailedError("Google Gemini rate limit reached (429).", retryable=True),
    )
    with caplog.at_level("WARNING", logger="marginx.analyst"), pytest.raises(AnalystFailedError):
        explain(request_model(), providers=[gemini])
    text = caplog.text
    assert "rate limit reached (429).); retrying once." in text
    assert "Mock provider failed: Google Gemini rate limit reached (429)." in text
