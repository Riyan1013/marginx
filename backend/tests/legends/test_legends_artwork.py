"""Market Legends card artwork. Cloudflare is always mocked: no real calls.

A guard transport fails any test that would reach the network, and fake
credentials are used throughout (the real .env is never read here).
"""

import base64
import json
import logging

import httpx
import pytest
from fastapi.testclient import TestClient

from finance.legends import artwork as artwork_module
from finance.legends.artwork import (
    ARTWORK_MODEL,
    ArtworkError,
    ArtworkLimiter,
    ArtworkService,
    build_prompt,
    clean_description,
)
from finance.legends.routes import get_artwork_service
from main import app

FAKE_ACCOUNT = "acct-fake-0000"
FAKE_TOKEN = "token-fake-secret-1111"
JPEG = b"\xff\xd8\xff\xe0" + b"fake-jpeg-bytes"
URL = "/api/v1/legends/artwork"


def fake_env(name):
    return {"CLOUDFLARE_ACCOUNT_ID": FAKE_ACCOUNT, "CLOUDFLARE_API_TOKEN": FAKE_TOKEN}.get(name)


class Recorder:
    """A mock Cloudflare: records requests and answers with a canned response."""

    def __init__(self, handler=None):
        self.requests: list[httpx.Request] = []
        self.handler = handler or (
            lambda request: httpx.Response(
                200, json={"result": {"image": base64.b64encode(JPEG).decode()}, "success": True}
            )
        )

    def __call__(self, request):
        self.requests.append(request)
        return self.handler(request)

    @property
    def transport(self):
        return httpx.MockTransport(self)


def service(recorder=None, limiter=None, environ=fake_env):
    recorder = recorder or Recorder()
    return ArtworkService(limiter or ArtworkLimiter(), transport=recorder.transport, environ=environ), recorder


@pytest.fixture
def api():
    """The real app, with the artwork service replaced by a mocked one."""
    svc, recorder = service()
    app.dependency_overrides[get_artwork_service] = lambda: svc
    yield TestClient(app), recorder, svc
    app.dependency_overrides.pop(get_artwork_service, None)


# --------------------------------------------------------------- what is sent

def test_only_the_prompt_and_steps_are_sent_to_cloudflare(api):
    client, recorder, _ = api
    response = client.post(URL, json={"category": "leather_fashion", "description": "brown leather wallet"})
    assert response.status_code == 200
    assert response.content == JPEG
    assert response.headers["content-type"] == "image/jpeg"
    assert response.headers["cache-control"] == "no-store"

    (sent,) = recorder.requests
    assert str(sent.url) == f"https://api.cloudflare.com/client/v4/accounts/{FAKE_ACCOUNT}/ai/run/{ARTWORK_MODEL}"
    assert sent.headers["authorization"] == f"Bearer {FAKE_TOKEN}"
    body = json.loads(sent.content)
    assert set(body) == {"prompt", "steps"}
    assert body["steps"] == 8
    assert "brown leather wallet (leather and fashion)" in body["prompt"]
    prompt = body["prompt"].lower()
    # art-v3: describe one recognisable, unmarked object; avoid words that make FLUX
    # draw lettering ("card", "rune", "engraved", "text") or a border ("ornament", "frame").
    assert "unmarked" in prompt and "one single object" in prompt and "pure black background" in prompt
    for trigger in ("card", "rune", "engraved", "text", "letter", "logo", "ornament", "frame", "border"):
        assert trigger not in prompt


def test_numbers_prices_and_addresses_never_reach_the_prompt(api):
    client, recorder, _ = api
    description = "wallet $25 sold@shop.com 40% margin www.x.io 1200 INR"
    client.post(URL, json={"category": "leather_fashion", "description": description})
    prompt = json.loads(recorder.requests[0].content)["prompt"]
    for leaked in ("25", "$", "@", "40", "%", "1200", ".com", "www."):
        assert leaked not in prompt


@pytest.mark.parametrize(
    "smuggled",
    [{"sellingPrice": 100}, {"profitMarginPercent": 20}, {"productName": "Acme"}, {"customerEmail": "a@b.c"}],
)
def test_requests_with_financial_or_customer_fields_are_rejected(api, smuggled):
    client, recorder, _ = api
    response = client.post(URL, json={"category": "textiles"} | smuggled)
    assert response.status_code == 422
    assert recorder.requests == []


@pytest.mark.parametrize(
    "payload",
    [{}, {"category": "weapons"}, {"category": "textiles", "description": "x" * 121}, {"category": "textiles", "description": 5}],
)
def test_invalid_artwork_requests_are_rejected(api, payload):
    client, recorder, _ = api
    assert client.post(URL, json=payload).status_code == 422
    assert recorder.requests == []


@pytest.mark.parametrize(
    ("raw", "cleaned"),
    [
        (None, ""),
        ("  brown   leather wallet  ", "brown leather wallet"),
        ("Hand-carved mango-wood vase", "Hand-carved mango-wood vase"),
        ("spice box <script>alert(1)</script>", "spice box script alert script"),
        ("12345", ""),
        ("a" * 200, "a" * 60),
        ("silk scarf with very long words that keep going past the sixty char limit", "silk scarf with very long words that keep going past the"),
    ],
)
def test_clean_description(raw, cleaned):
    assert clean_description(raw) == cleaned


def test_missing_description_uses_the_category_subject():
    assert "an ornate box of exotic spices" in build_prompt("food_spices", None)
    assert "an ornate box of exotic spices" in build_prompt("food_spices", "  123 ")


def test_every_category_builds_a_prompt_within_the_model_limit():
    for category in artwork_module.CATEGORIES:
        prompt = build_prompt(category, "x" * 60)
        assert 0 < len(prompt) <= 2048


# --------------------------------------------------------------- errors carry no secrets

@pytest.mark.parametrize(
    ("handler", "status", "code"),
    [
        (lambda r: httpx.Response(401, json={"errors": [{"message": FAKE_TOKEN}]}), 502, "rejected"),
        (lambda r: httpx.Response(403), 502, "rejected"),
        (lambda r: httpx.Response(429), 429, "rate_limited"),
        (lambda r: httpx.Response(500, text=f"boom {FAKE_ACCOUNT}"), 502, "failed"),
        (lambda r: httpx.Response(200, json={"result": {}}), 502, "failed"),
        (lambda r: httpx.Response(200, json={"result": {"image": "not base64!"}}), 502, "failed"),
        (lambda r: httpx.Response(200, json={"result": {"image": base64.b64encode(b"<html>").decode()}}), 502, "failed"),
        (lambda r: httpx.Response(200, text="not json"), 502, "failed"),
    ],
)
def test_cloudflare_errors_become_safe_messages(handler, status, code, caplog):
    svc, _ = service(Recorder(handler))
    app.dependency_overrides[get_artwork_service] = lambda: svc
    try:
        with caplog.at_level(logging.DEBUG):
            response = TestClient(app).post(URL, json={"category": "textiles"})
    finally:
        app.dependency_overrides.pop(get_artwork_service, None)
    assert response.status_code == status
    assert response.json()["detail"]["code"] == code
    for secret in (FAKE_ACCOUNT, FAKE_TOKEN):
        assert secret not in response.text
        assert secret not in caplog.text


@pytest.mark.parametrize(
    ("exc", "code", "status"),
    [(httpx.ReadTimeout("slow"), "timeout", 504), (httpx.ConnectError(f"https://x/{FAKE_ACCOUNT}"), "unreachable", 502)],
)
def test_timeouts_and_network_errors_hide_the_url(exc, code, status, caplog):
    def handler(request):
        raise exc

    svc, _ = service(Recorder(handler))
    with caplog.at_level(logging.DEBUG), pytest.raises(ArtworkError) as info:
        svc.generate("textiles", None)
    assert info.value.code == code
    assert info.value.status_code == status
    assert FAKE_ACCOUNT not in str(info.value)
    assert FAKE_ACCOUNT not in caplog.text


def test_timeout_is_12_seconds():
    assert artwork_module.REQUEST_TIMEOUT_SECONDS == 12.0


def test_missing_credentials_give_503_without_calling_cloudflare():
    recorder = Recorder()
    svc, _ = service(recorder, environ=lambda name: None)
    with pytest.raises(ArtworkError) as info:
        svc.generate("textiles", None)
    assert info.value.code == "not_configured"
    assert info.value.status_code == 503
    assert recorder.requests == []
    assert svc.limiter.used_today == 0  # a refused-before-sending call costs nothing


# --------------------------------------------------------------- rate limit and daily cap

class FakeClock:
    def __init__(self):
        self.now = 1000.0
        self.day = "2026-12-22"

    def clock(self):
        return self.now

    def today(self):
        return self.day


def test_rate_limit_allows_four_a_minute():
    clock = FakeClock()
    limiter = ArtworkLimiter(clock=clock.clock, today=clock.today)
    for _ in range(4):
        limiter.acquire()
    with pytest.raises(ArtworkError) as info:
        limiter.acquire()
    assert info.value.code == "rate_limited"
    assert info.value.status_code == 429
    assert 1 <= info.value.retry_after <= 61
    clock.now += 60
    limiter.acquire()  # the window has moved on


def test_daily_cap_stops_at_40_and_resets_the_next_day():
    clock = FakeClock()
    limiter = ArtworkLimiter(clock=clock.clock, today=clock.today)
    for _ in range(40):
        limiter.acquire()
        clock.now += 20  # stay under the per-minute limit
    with pytest.raises(ArtworkError) as info:
        limiter.acquire()
    assert info.value.code == "daily_cap"
    clock.day = "2026-12-23"
    limiter.acquire()
    assert limiter.used_today == 1


def test_daily_cap_stays_inside_the_free_allowance():
    neurons_per_image = 4 * 4.8 + artwork_module.STEPS * 9.6  # 1024x1024 = four 512 tiles
    assert artwork_module.DAILY_CAP * neurons_per_image < 10_000 * 0.5


def test_failed_calls_still_count_towards_the_limits():
    clock = FakeClock()
    limiter = ArtworkLimiter(clock=clock.clock, today=clock.today)
    svc, _ = service(Recorder(lambda r: httpx.Response(500)), limiter=limiter)
    with pytest.raises(ArtworkError):
        svc.generate("textiles", None)
    assert limiter.used_today == 1


def test_rate_limit_through_the_api_returns_retry_after():
    clock = FakeClock()
    svc, recorder = service(limiter=ArtworkLimiter(per_minute=1, clock=clock.clock, today=clock.today))
    app.dependency_overrides[get_artwork_service] = lambda: svc
    try:
        client = TestClient(app)
        assert client.post(URL, json={"category": "textiles"}).status_code == 200
        response = client.post(URL, json={"category": "textiles"})
    finally:
        app.dependency_overrides.pop(get_artwork_service, None)
    assert response.status_code == 429
    assert response.json()["detail"]["code"] == "rate_limited"
    assert "retry-after" in response.headers
    assert len(recorder.requests) == 1


# --------------------------------------------------------------- never reaches the network

def test_default_service_reads_credentials_from_the_environment(monkeypatch):
    monkeypatch.delenv("CLOUDFLARE_ACCOUNT_ID", raising=False)
    monkeypatch.delenv("CLOUDFLARE_API_TOKEN", raising=False)
    with pytest.raises(ArtworkError) as info:
        ArtworkService().generate("textiles", None)  # fails before any network call
    assert info.value.code == "not_configured"
