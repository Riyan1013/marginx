"""The rate cache and GET /api/v1/rates/latest. The provider is always a fake."""

from __future__ import annotations

import threading
import time
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from itertools import permutations

import pytest
from fastapi.testclient import TestClient

from finance.rates import service
from finance.rates.provider import RateProviderError
from finance.rates.service import BASE_ORDER, CACHE_FOR, PAUSE_AFTER_FAILURE, RateBook, RateUnavailableError, market_pair
from finance.safety.limits import DAY, GROUPS, STUDIO_MESSAGE, STUDIO_RULES, Rule
from finance.studio.currencies import SUPPORTED_CURRENCIES
from main import app

MONDAY = datetime(2026, 12, 28, 6, 0, tzinfo=timezone.utc)
URL = "/api/v1/rates/latest"
#: Made-up units per US dollar, one for every supported currency.
PER_USD = {"AUD": "1.5", "CAD": "1.4", "CNY": "7", "EUR": "0.9", "GBP": "0.75", "INR": "92.83", "JPY": "150", "USD": "1"}


class Provider:
    """Answers from PER_USD, or fails when told to, and counts the calls."""

    def __init__(self):
        self.now = MONDAY
        self.day = date(2026, 12, 28)
        self.error: RateProviderError | None = None
        self.factor = Decimal(1)
        self.calls: list[tuple[str, str]] = []

    def fetch(self, base, quote, today):
        self.calls.append((base, quote))
        if self.error:
            raise self.error
        return (Decimal(PER_USD[quote]) / Decimal(PER_USD[base]) * self.factor).quantize(Decimal("0.0001")), self.day


@pytest.fixture
def provider(monkeypatch):
    fake = Provider()
    monkeypatch.setattr(service, "BOOK", RateBook(fake.fetch, lambda: fake.now))
    return fake


@pytest.fixture
def client():
    return TestClient(app)


def get(client, base="USD", quote="INR"):
    return client.get(URL, params={"base": base, "quote": quote})


DOWN = RateProviderError("timed out", down=True)
BAD = RateProviderError("rate is missing")


# ------------------------------------------------------------------- answers
def test_the_answer_carries_rate_source_date_and_fetch_time(client, provider):
    response = get(client)
    assert response.status_code == 200
    assert response.json() == {
        "base": "USD", "quote": "INR", "rate": "92.83", "source": "Frankfurter",
        "rateDate": "2026-12-28", "fetchedAt": "2026-12-28T06:00:00Z", "status": "latest",
    }
    assert response.headers["cache-control"] == "no-store"


def test_both_directions_are_the_same_rate_from_one_call(client, provider):
    there, back = get(client, "USD", "INR").json(), get(client, "INR", "USD").json()
    assert (back["base"], back["quote"], back["rate"]) == ("INR", "USD", "0.01077237962")
    assert abs(Decimal(there["rate"]) * Decimal(back["rate"]) - 1) < Decimal("1e-9")
    assert provider.calls == [("USD", "INR")]  # asked once, the way the market writes it


def test_every_pair_of_supported_currencies(client, provider):
    assert set(BASE_ORDER) == set(SUPPORTED_CURRENCIES) == set(PER_USD)
    for base, quote in permutations(SUPPORTED_CURRENCIES, 2):
        data = get(client, base, quote).json()
        expected = Decimal(PER_USD[quote]) / Decimal(PER_USD[base])
        assert (data["base"], data["quote"]) == (base, quote)
        assert abs(Decimal(data["rate"]) / expected - 1) < Decimal("0.0002"), (base, quote, data["rate"])
        assert "E" not in data["rate"] and len(data["rate"].partition(".")[2]) <= 12  # what the form keeps
    assert len(provider.calls) == 28  # 8 currencies, one direction each


def test_the_market_direction():
    assert market_pair("INR", "USD") == market_pair("USD", "INR") == ("USD", "INR")
    assert market_pair("USD", "EUR") == ("EUR", "USD")
    assert market_pair("GBP", "EUR") == ("EUR", "GBP")
    assert market_pair("INR", "JPY") == ("JPY", "INR")


def test_a_weekend_shows_the_date_the_rate_is_for(client, provider):
    provider.now = datetime(2026, 12, 27, 12, tzinfo=timezone.utc)  # a Sunday
    provider.day = date(2026, 12, 24)
    data = get(client).json()
    assert (data["rateDate"], data["status"]) == ("2026-12-24", "latest")


@pytest.mark.parametrize("base,quote,where", [("USD", "USD", "quote"), ("USD", "CHF", "quote"), ("XXX", "INR", "base"), ("usd", "INR", "base"), ("USD", "", "quote")])
def test_same_or_unsupported_currencies_never_reach_the_provider(client, provider, base, quote, where):
    response = get(client, base, quote)
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["query", where]
    assert provider.calls == []


def test_read_only(client, provider):
    for method in ("post", "put", "delete", "patch"):
        assert getattr(client, method)(URL).status_code == 405


# --------------------------------------------------------------------- cache
def test_answers_are_cached_for_an_hour(client, provider):
    get(client)
    provider.factor = Decimal(2)
    provider.now += CACHE_FOR - timedelta(seconds=1)
    assert get(client).json()["rate"] == "92.83"
    assert len(provider.calls) == 1
    provider.now += timedelta(seconds=1)
    data = get(client).json()
    assert (data["rate"], data["status"], len(provider.calls)) == ("185.66", "latest", 2)
    assert data["fetchedAt"] == "2026-12-28T07:00:00Z"


# ------------------------------------------------------------------ failures
@pytest.mark.parametrize("error", [DOWN, BAD])
def test_no_earlier_rate_means_unavailable(client, provider, error):
    provider.error = error
    response = get(client)
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "rate_unavailable"
    assert "still type a rate" in response.json()["detail"]["message"]
    assert "rate" not in response.json()


@pytest.mark.parametrize("error", [DOWN, BAD])
def test_a_failure_returns_the_last_good_rate_clearly_marked(client, provider, error):
    get(client)
    provider.now += timedelta(days=3)
    provider.error = error
    for base, quote, rate in (("USD", "INR", "92.83"), ("INR", "USD", "0.01077237962")):
        data = get(client, base, quote).json()
        assert data["status"] == "last_good"
        assert (data["rate"], data["rateDate"], data["fetchedAt"]) == (rate, "2026-12-28", "2026-12-28T06:00:00Z")


def test_recovers_after_a_failure(client, provider):
    get(client)
    provider.now += CACHE_FOR
    provider.error = DOWN
    assert get(client).json()["status"] == "last_good"
    provider.error = None
    provider.day = date(2026, 12, 28)
    provider.now += PAUSE_AFTER_FAILURE
    assert get(client).json()["status"] == "latest"


def test_an_outage_is_not_asked_about_again_for_a_minute(client, provider):
    provider.error = DOWN
    assert [get(client).status_code, get(client).status_code, get(client, "EUR", "GBP").status_code] == [503] * 3
    assert len(provider.calls) == 1  # the whole provider is down, so other pairs wait too
    provider.now += PAUSE_AFTER_FAILURE
    get(client)
    assert len(provider.calls) == 2


def test_bad_data_for_one_pair_leaves_the_others_alone(client, provider):
    provider.error = BAD
    assert get(client).status_code == 503
    provider.error = None
    assert get(client).status_code == 503  # still paused
    assert get(client, "EUR", "GBP").status_code == 200


def test_another_pair_is_never_used_instead(client, provider):
    get(client, "EUR", "USD")
    get(client, "EUR", "INR")
    provider.error = DOWN
    assert get(client, "USD", "INR").status_code == 503  # it could be crossed, but that would be our own rate


def test_an_older_answer_never_replaces_a_newer_one(client, provider):
    get(client)
    provider.now += CACHE_FOR
    provider.day, provider.factor = date(2026, 12, 24), Decimal(2)
    data = get(client).json()
    assert (data["rate"], data["rateDate"], data["status"]) == ("92.83", "2026-12-28", "last_good")


def test_simultaneous_requests_share_one_slow_call():
    calls = []

    def slow(base, quote, today):
        calls.append(1)
        time.sleep(0.2)
        return Decimal("92.83"), today

    book = RateBook(slow, lambda: MONDAY)
    results = []
    threads = [threading.Thread(target=lambda: results.append(book.latest("USD", "INR").rate)) for _ in range(12)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert len(calls) == 1 and results == [Decimal("92.83")] * 12


def test_simultaneous_requests_in_an_outage_share_one_wait():
    calls = []

    def failing(base, quote, today):
        calls.append(1)
        time.sleep(0.2)
        raise DOWN

    book = RateBook(failing, lambda: MONDAY)
    refused = []

    def ask():
        try:
            book.latest("USD", "INR")
        except RateUnavailableError:
            refused.append(1)

    threads = [threading.Thread(target=ask) for _ in range(12)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert len(calls) == 1 and len(refused) == 12


# -------------------------------------------------------------------- limits
def test_uses_the_studio_rate_limit(client, provider, monkeypatch):
    assert GROUPS[("GET", URL)] == "studio"
    monkeypatch.setitem(STUDIO_RULES, "shared", (Rule("visitor", 3, DAY, STUDIO_MESSAGE),))
    assert [get(client).status_code for _ in range(4)] == [200, 200, 200, 429]
