"""The Frankfurter adapter (finance/rates/provider.py). Every answer here is made up: nothing is called."""

from __future__ import annotations

import json
import time
from datetime import date
from decimal import Decimal

import httpx
import pytest

from finance.rates import provider
from finance.rates.provider import RateProviderError, fetch_latest, read_answer

TODAY = date(2026, 12, 28)  # a Monday
GOOD = {"date": "2026-12-28", "base": "USD", "quote": "INR", "rate": 92.83}


def read(**changes):
    body = {**GOOD, **changes}
    return read_answer(json.dumps({k: v for k, v in body.items() if v is not ...}).encode(), "USD", "INR", TODAY)


def fetch(handler):
    return fetch_latest("USD", "INR", TODAY, transport=httpx.MockTransport(handler))


def test_asks_for_one_pair_and_sends_nothing_else():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json=GOOD)

    assert fetch(handler) == (Decimal("92.83"), date(2026, 12, 28))
    assert [str(r.url) for r in seen] == ["https://api.frankfurter.dev/v2/rate/USD/INR"]
    assert seen[0].method == "GET" and seen[0].content == b""
    assert "cookie" not in seen[0].headers and "authorization" not in seen[0].headers


def test_the_rate_keeps_exactly_the_published_digits():
    body = b'{"date":"2026-12-28","base":"USD","quote":"INR","rate":92.830000000000001}'
    assert read_answer(body, "USD", "INR", TODAY)[0] == Decimal("92.830000000000001")
    assert read(rate=93)[0] == Decimal(93)  # a whole number is a rate too


@pytest.mark.parametrize("day", ["2026-12-24", "2026-12-26", "2026-12-27", "2026-12-14"])
def test_an_earlier_date_is_kept_as_published(day):
    """After a holiday or a weekend the latest rate has an earlier (or a weekend) date."""
    assert read(date=day)[1] == date.fromisoformat(day)


@pytest.mark.parametrize(
    "changes",
    [
        {"rate": 0}, {"rate": -92.83}, {"rate": "92.83"}, {"rate": True}, {"rate": None}, {"rate": ...},
        {"rate": [92.83]}, {"rate": 1e8}, {"rate": 1e-9}, {"rate": float("nan")}, {"rate": float("inf")},
        {"base": "INR", "quote": "USD"}, {"base": "EUR"}, {"quote": "JPY"}, {"base": ...}, {"quote": None}, {"base": "usd"},
        {"date": "2026-12-29"}, {"date": "2026-12-13"}, {"date": "1999-01-04"}, {"date": "2026-02-30"}, {"date": "28/12/2026"},
        {"date": "20261228"}, {"date": "2026-12-28T00:00:00"}, {"date": 20261228}, {"date": None}, {"date": ...},
    ],
    ids=str,
)
def test_a_wrong_answer_is_refused(changes):
    with pytest.raises(RateProviderError) as caught:
        read(**changes)
    assert not caught.value.down


@pytest.mark.parametrize(
    "body", [b"", b"<html>", b"[]", b"null", b"92.83", b'{"rate": 92.83', b"\xff\xfe", b"[" * 9000, b'{"rate": 1e99999999999999999999}']
)
def test_an_unreadable_answer_is_refused(body):
    with pytest.raises(RateProviderError):
        read_answer(body, "USD", "INR", TODAY)


@pytest.mark.parametrize("status,down", [(404, False), (422, False), (302, False), (204, False), (429, True), (500, True), (503, True)])
def test_only_a_200_is_read(status, down):
    with pytest.raises(RateProviderError) as caught:
        fetch(lambda request: httpx.Response(status, json=GOOD))
    assert caught.value.down is down


@pytest.mark.parametrize("error", [httpx.ConnectTimeout, httpx.ReadTimeout, httpx.ConnectError, httpx.RemoteProtocolError])
def test_network_failures_are_provider_failures(error):
    def handler(request):
        raise error("no", request=request)

    with pytest.raises(RateProviderError) as caught:
        fetch(handler)
    assert caught.value.down


def test_an_answer_that_trickles_in_is_cut_off(monkeypatch):
    clock = iter(range(0, 100, 2))  # every look at the clock is 2 seconds later
    monkeypatch.setattr(provider.time, "monotonic", lambda: next(clock))
    sent = []

    class Slow(httpx.SyncByteStream):
        def __iter__(self):
            for _ in range(50):
                sent.append(1)
                yield b" "

    with pytest.raises(RateProviderError, match="too slow"):
        fetch(lambda request: httpx.Response(200, stream=Slow()))
    assert len(sent) < 5


def test_a_huge_answer_is_not_read_to_the_end():
    with pytest.raises(RateProviderError, match="too large"):
        fetch(lambda request: httpx.Response(200, content=b" " * 1_000_000))


def test_the_whole_call_has_one_time_limit(monkeypatch):
    """Connecting can take several timeouts in a row (one per address): the caller does not wait for them."""
    monkeypatch.setattr(provider, "TOTAL_TIMEOUT_SECONDS", 0.2)

    def handler(request):
        time.sleep(1.5)
        return httpx.Response(200, json=GOOD)

    started = time.perf_counter()
    with pytest.raises(RateProviderError, match="in time") as caught:
        fetch(handler)
    assert caught.value.down and time.perf_counter() - started < 1


def test_the_timeout_is_short():
    assert provider.STEP_TIMEOUT_SECONDS <= 3 and provider.TOTAL_TIMEOUT_SECONDS <= 4
