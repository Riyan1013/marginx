"""Rate limits on Studio and the AI Analyst (finance/safety/limits.py)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from finance.safety.clientip import Caller
from finance.safety.limits import AI_GLOBAL, AI_GLOBAL_HOUR, AI_RULES, DAY, HOUR, MINUTE, Limiter, install_safety


class Clock:
    def __init__(self, now: float = 1_800_000_000.0):  # a fixed instant
        self.now = now

    def __call__(self) -> float:
        return self.now


def visitor(ip: str) -> Caller:
    return Caller("visitor", f"ip:{ip}")


def shared(ip: str) -> Caller:
    return Caller("shared", f"peer:{ip}")


def start_of_day(clock: Clock) -> None:
    clock.now = (clock.now // DAY) * DAY + 1


# ------------------------------------------------------------------- studio
def test_nonstop_typing_is_never_limited():
    """400 ms debounce: at most 150 analyses and 150 sensitivity requests a minute."""
    clock = Clock()
    limiter = Limiter(clock)
    start_of_day(clock)
    for _ in range(150):
        assert limiter.check("studio", visitor("203.0.113.9")) is None
        assert limiter.check("studio", visitor("203.0.113.9")) is None
        clock.now += 0.4


def test_studio_limit_is_600_a_minute_per_visitor():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for _ in range(600):
        assert limiter.check("studio", visitor("203.0.113.9")) is None
    refusal = limiter.check("studio", visitor("203.0.113.9"))
    assert refusal is not None and refusal.retry_after <= 60
    assert "recalculating faster" in refusal.message()
    assert limiter.check("studio", visitor("203.0.113.10")) is None  # others unaffected
    clock.now += 60
    assert limiter.check("studio", visitor("203.0.113.9")) is None  # next minute


def test_shared_address_carries_many_visitors_without_blocking():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for _ in range(6000):
        assert limiter.check("studio", shared("76.76.21.1")) is None
    assert limiter.check("studio", shared("76.76.21.1")) is not None


def test_refused_requests_are_not_counted():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for _ in range(600):
        limiter.check("studio", visitor("203.0.113.9"))
    for _ in range(1000):
        assert limiter.check("studio", visitor("203.0.113.9")) is not None
    clock.now += 60
    for _ in range(600):
        assert limiter.check("studio", visitor("203.0.113.9")) is None


# ---------------------------------------------------------------------- AI
def test_ai_allows_5_per_10_minutes_per_visitor():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for _ in range(5):
        assert limiter.check("ai", visitor("203.0.113.9")) is None
    refusal = limiter.check("ai", visitor("203.0.113.9"))
    assert refusal is not None
    assert "5 explanations per 10 minutes" in refusal.message()
    assert limiter.check("ai", visitor("203.0.113.10")) is None
    clock.now += 600
    assert limiter.check("ai", visitor("203.0.113.9")) is None


def test_ai_allows_30_per_day_per_visitor():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for _ in range(30):
        assert limiter.check("ai", visitor("203.0.113.9")) is None
        clock.now += 600  # spread out, so only the daily limit applies
    refusal = limiter.check("ai", visitor("203.0.113.9"))
    assert refusal is not None and "today's AI Analyst limit of 30" in refusal.message()
    assert "midnight UTC" in refusal.message()


def test_ai_hourly_total_caps_all_visitors_together():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for n in range(AI_GLOBAL_HOUR.limit):
        assert limiter.check("ai", visitor(f"10.1.0.{n}")) is None
    refusal = limiter.check("ai", visitor("203.0.113.200"))
    assert refusal is not None and refusal.rule is AI_GLOBAL_HOUR
    assert "hourly limit for all users" in refusal.message()
    clock.now += HOUR
    assert limiter.check("ai", visitor("203.0.113.200")) is None


def test_ai_daily_total_caps_all_visitors_together():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    n = 0
    while n < AI_GLOBAL.limit:
        for _ in range(AI_GLOBAL_HOUR.limit):
            assert limiter.check("ai", visitor(f"10.1.{n // 250}.{n % 250}")) is None
            n += 1
        clock.now += HOUR
    refusal = limiter.check("ai", visitor("203.0.113.200"))
    assert refusal is not None and refusal.rule is AI_GLOBAL
    assert "daily limit for all users" in refusal.message()
    # Direct and shared callers share the same total.
    assert limiter.check("ai", Caller("direct", "direct:all")) is not None
    assert limiter.check("ai", shared("76.76.21.1")) is not None
    clock.now += DAY  # next UTC day
    assert limiter.check("ai", visitor("203.0.113.200")) is None


def test_no_single_shared_address_can_use_the_whole_daily_total():
    assert AI_RULES["shared"][1].limit < AI_GLOBAL.limit
    assert AI_RULES["visitor"][1].limit < AI_GLOBAL.limit


def test_direct_callers_get_the_strict_ai_limit():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    direct = Caller("direct", "direct:all")
    for _ in range(5):
        assert limiter.check("ai", direct) is None
    assert limiter.check("ai", direct) is not None


def test_shared_mode_ai_limit_is_30_an_hour_and_100_a_day():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for _ in range(30):
        assert limiter.check("ai", shared("76.76.21.1")) is None
    assert limiter.check("ai", shared("76.76.21.1")).rule.limit == 30
    for _ in range(3):
        clock.now += HOUR
        for _ in range(30 if _ < 2 else 10):
            assert limiter.check("ai", shared("76.76.21.1")) is None
    clock.now += HOUR
    refusal = limiter.check("ai", shared("76.76.21.1"))
    assert refusal is not None and refusal.rule.limit == 100


def proxied(ip: str) -> Caller:
    from finance.safety.clientip import identify

    headers = {"x-marginx-proxy-secret": "test-secret-not-real", "x-marginx-client-ip": ip}
    return identify(headers, None, {"MARGINX_PROXY_SECRET": "test-secret-not-real"})


def test_two_64s_in_one_48_do_not_block_each_other():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for _ in range(5):
        assert limiter.check("ai", proxied("2001:db8:aa:1::1")) is None
    assert limiter.check("ai", proxied("2001:db8:aa:1::2")) is not None  # same /64: its own 5 are used
    for _ in range(5):
        assert limiter.check("ai", proxied("2001:db8:aa:2::1")) is None  # neighbour /64 unaffected


def test_rotating_through_many_64s_hits_the_48_limit():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for n in range(20):
        assert limiter.check("ai", proxied(f"2001:db8:aa:{n:x}::1")) is None  # 20 different /64s
    refusal = limiter.check("ai", proxied("2001:db8:aa:ff::1"))  # a fresh /64, same /48
    assert refusal is not None and refusal.rule.scope == "network" and refusal.rule.limit == 20
    assert "Your network" in refusal.message()
    assert limiter.check("ai", proxied("2001:db8:ab::1")) is None  # another /48


def test_the_48_daily_limit_is_80():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    used = 0
    while used < 80:
        for _ in range(20):
            assert limiter.check("ai", proxied(f"2001:db8:aa:{used:x}::1")) is None
            used += 1
        clock.now += 10 * MINUTE
        if used % 40 == 0:
            clock.now += HOUR  # stay under the global hourly cap
    refusal = limiter.check("ai", proxied("2001:db8:aa:fff::1"))
    assert refusal is not None and refusal.rule.scope == "network" and refusal.rule.limit == 80


def test_ipv4_mapped_ipv6_shares_the_ipv4_limit():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for _ in range(5):
        assert limiter.check("ai", proxied("203.0.113.9")) is None
    assert limiter.check("ai", proxied("::ffff:203.0.113.9")) is not None
    assert proxied("::ffff:203.0.113.9").key == proxied("203.0.113.9").key == "ip:203.0.113.9"


def test_studio_uses_the_64():
    a, b = proxied("2001:db8:aa:1::1"), proxied("2001:db8:aa:2::1")
    assert a.key_for("visitor") != b.key_for("visitor")
    assert a.key_for("network") == b.key_for("network")
    assert all(rule.scope == "visitor" for rule in limits_module().STUDIO_RULES["visitor"])


def limits_module():
    from finance.safety import limits

    return limits


# ---------------------------------------------------------------- artwork
def test_artwork_allows_4_a_minute_and_10_a_day_per_visitor():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for _ in range(4):
        assert limiter.check("artwork", proxied("203.0.113.9")) is None
    minute = limiter.check("artwork", proxied("203.0.113.9"))
    assert minute is not None and minute.rule.code == "rate_limited"
    assert limiter.check("artwork", proxied("203.0.113.10")) is None  # another visitor
    for _ in range(6):
        clock.now += MINUTE
        assert limiter.check("artwork", proxied("203.0.113.9")) is None
    clock.now += MINUTE
    day = limiter.check("artwork", proxied("203.0.113.9"))
    assert day is not None and day.rule.code == "visitor_daily_cap"
    assert "midnight UTC" in day.message()


def test_artwork_direct_callers_share_one_allowance_and_shared_mode_adds_nothing():
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for _ in range(4):
        assert limiter.check("artwork", Caller("direct", "direct:all")) is None
    assert limiter.check("artwork", Caller("direct", "direct:all")) is not None
    for _ in range(50):
        assert limiter.check("artwork", shared("76.76.21.1")) is None  # service-wide limits still apply in the service


def test_memory_is_bounded_and_never_drops_ai_counters(monkeypatch):
    from finance.safety import limits

    monkeypatch.setattr(limits, "MAX_COUNTERS", 100)
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for _ in range(5):
        assert limiter.check("ai", visitor("203.0.113.9")) is None
    for n in range(500):
        assert limiter.check("studio", visitor(f"10.0.{n // 250}.{n % 250}")) is None
        if n % 50 == 0:
            clock.now += limits.PRUNE_EVERY / 4  # stay inside the same minute
    assert len(limiter._counts["studio"]) <= 500
    # Flooding Studio keys does not reset the AI limit.
    assert limiter.check("ai", visitor("203.0.113.9")) is not None


def test_pruning_keeps_live_counters_and_runs_at_most_every_few_seconds(monkeypatch):
    from finance.safety import limits

    monkeypatch.setattr(limits, "MAX_COUNTERS", 10)
    clock = Clock()
    start_of_day(clock)
    limiter = Limiter(clock)
    for n in range(11):
        limiter.check("studio", visitor(f"10.0.0.{n}"))
    assert len(limiter._counts["studio"]) == 0  # all live and over the cap: dropped once
    for n in range(20):
        limiter.check("studio", visitor(f"10.0.1.{n}"))
    assert len(limiter._counts["studio"]) == 20  # no second prune within PRUNE_EVERY


# --------------------------------------------------------- through the app
@pytest.fixture()
def app_client(monkeypatch):
    from finance.analyst.routes import get_providers
    from main import app

    monkeypatch.delenv("MARGINX_PROXY_SECRET", raising=False)
    app.dependency_overrides[get_providers] = lambda: []  # no AI call is ever made
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_providers, None)


DEMO = {
    "productName": "Wallet",
    "sourceCurrency": "INR",
    "targetCurrency": "USD",
    "base": {
        "productCost": 1400, "otherFixedCosts": 100, "shippingCost": 6, "sellingPrice": 36,
        "platformFeePercent": 12, "paymentFeePercent": 2.9, "exchangeRate": 84,
    },
}


def test_explain_is_refused_with_a_friendly_message_after_the_limit(app_client, monkeypatch):
    monkeypatch.setenv("MARGINX_PROXY_SECRET", "test-secret-not-real")
    headers = {"x-marginx-proxy-secret": "test-secret-not-real", "x-marginx-client-ip": "203.0.113.9"}
    statuses = [
        app_client.post("/api/v1/analyst/explain", json={"analysis": DEMO}, headers=headers).status_code
        for _ in range(5)
    ]
    assert 429 not in statuses
    refused = app_client.post("/api/v1/analyst/explain", json={"analysis": DEMO}, headers=headers)
    assert refused.status_code == 429
    body = refused.json()
    assert "AI Analyst limit" in body["detail"]
    assert body["limit"] == "ai"
    assert int(refused.headers["retry-after"]) == body["retryAfterSeconds"] > 0
    # Another visitor through the proxy is not affected.
    other = dict(headers, **{"x-marginx-client-ip": "203.0.113.10"})
    assert app_client.post("/api/v1/analyst/explain", json={"analysis": DEMO}, headers=other).status_code != 429


def test_rotating_a_spoofed_visitor_ip_does_not_bypass_the_limit(app_client, monkeypatch):
    monkeypatch.setenv("MARGINX_PROXY_SECRET", "test-secret-not-real")
    codes = []
    for n in range(8):
        # A direct caller (no secret) changing every header on every request.
        headers = {"x-marginx-client-ip": f"203.0.113.{n}", "x-forwarded-for": f"198.51.100.{n}"}
        codes.append(app_client.post("/api/v1/analyst/explain", json={"analysis": DEMO}, headers=headers).status_code)
    assert codes.count(429) == 3  # all direct callers share one bucket: 5, then refused


def test_studio_is_limited_but_other_endpoints_are_not(app_client):
    for _ in range(3):
        assert app_client.post("/api/v1/studio/analysis", json=DEMO).status_code == 200
    assert app_client.get("/health").status_code == 200


@pytest.mark.parametrize(
    "path",
    ["/api/v1/analyst/explain/", "/api/v1/analyst//explain", "/API/v1/analyst/explain"],
)
def test_path_variants_do_not_reach_the_endpoint_unlimited(app_client, path):
    """Variants either fail to route or redirect to the limited path."""
    response = app_client.post(path, json={"analysis": DEMO}, follow_redirects=False)
    assert response.status_code in (307, 308, 404, 405)


# ------------------------------------------------------------ rollout check
def test_safety_check_reports_mode_without_revealing_anything(app_client, monkeypatch):
    body = app_client.get("/api/v1/safety/check").json()
    assert body == {"mode": "shared", "proxyHeaderReceived": False, "visitorIpReceived": False}

    headers = {"x-marginx-proxy-secret": "test-secret-not-real", "x-marginx-client-ip": "203.0.113.9"}
    body = app_client.get("/api/v1/safety/check", headers=headers).json()
    assert body == {"mode": "shared", "proxyHeaderReceived": True, "visitorIpReceived": True}

    monkeypatch.setenv("MARGINX_PROXY_SECRET", "test-secret-not-real")
    response = app_client.get("/api/v1/safety/check", headers=headers)
    assert response.json()["mode"] == "visitor"
    assert "203.0.113.9" not in response.text and "test-secret-not-real" not in response.text
    assert app_client.get("/api/v1/safety/check").json()["mode"] == "direct"


def test_root_path_prefix_does_not_switch_the_limits_off():
    from finance.safety.limits import _route_path

    assert _route_path({"path": "/svc/api/v1/analyst/explain", "root_path": "/svc"}) == "/api/v1/analyst/explain"
    assert _route_path({"path": "/api/v1/analyst/explain", "root_path": ""}) == "/api/v1/analyst/explain"


def test_analyst_status_is_not_limited(app_client):
    for _ in range(3):
        assert app_client.get("/api/v1/analyst/status").status_code == 200
    from finance.safety.limits import GROUPS

    assert ("GET", "/api/v1/analyst/status") not in GROUPS


# ------------------------------------------------------- artwork, through the app
class _ArtStub:
    def __init__(self):
        self.calls = 0

    def generate(self, category, description):
        from finance.legends.artwork import Artwork

        self.calls += 1
        return Artwork(image=b"\xff\xd8\xff fake jpeg", media_type="image/jpeg")


def test_artwork_limit_answers_in_the_artwork_error_shape(app_client, monkeypatch):
    from finance.legends.routes import get_artwork_service
    from main import app

    stub = _ArtStub()
    app.dependency_overrides[get_artwork_service] = lambda: stub  # never calls Cloudflare
    monkeypatch.setenv("MARGINX_PROXY_SECRET", "test-secret-not-real")
    headers = {"x-marginx-proxy-secret": "test-secret-not-real", "x-marginx-client-ip": "203.0.113.9"}
    try:
        codes = [
            app_client.post("/api/v1/legends/artwork", json={"category": "textiles"}, headers=headers).status_code
            for _ in range(5)
        ]
        assert codes == [200, 200, 200, 200, 429]
        refused = app_client.post("/api/v1/legends/artwork", json={"category": "textiles"}, headers=headers)
        body = refused.json()
        assert body["detail"]["code"] == "rate_limited"
        assert "4 pictures a minute" in body["detail"]["message"]
        assert int(refused.headers["retry-after"]) > 0
        assert stub.calls == 4  # refused requests never reach the artwork service
    finally:
        app.dependency_overrides.pop(get_artwork_service, None)


@pytest.mark.parametrize(
    ("secret", "sent"),
    [("", ""), ("test-secret-not-real", "test-secret-not-real"), ("test-secret-not-real", "test-secret-wrong")],
)
def test_safety_check_returns_only_fixed_words_and_booleans(app_client, monkeypatch, secret, sent):
    if secret:
        monkeypatch.setenv("MARGINX_PROXY_SECRET", secret)
    headers = {"x-marginx-client-ip": "2001:db8:aa:1::1", "x-forwarded-for": "198.51.100.7"}
    if sent:
        headers["x-marginx-proxy-secret"] = sent
    response = app_client.get("/api/v1/safety/check", headers=headers)
    body = response.json()
    assert set(body) == {"mode", "proxyHeaderReceived", "visitorIpReceived"}
    assert body["mode"] in {"shared", "visitor", "direct"}
    assert isinstance(body["proxyHeaderReceived"], bool) and isinstance(body["visitorIpReceived"], bool)
    for fragment in ("2001", "198.51", "test-secret", "secret-not", "not-real", "wrong"):
        assert fragment not in response.text
    assert not any(name.startswith("x-marginx") for name in response.headers)
