"""RateBook: the latest reference rate of each pair, cached, with the last good one kept.

Each pair is asked for in one direction only, the way the market writes it
("1 USD = ... INR"). The other direction is 1 / rate, so both always agree and a
small rate is not rounded away by the provider.

- A rate younger than CACHE_FOR is returned without a call.
- When the provider fails, the last good rate is returned with its own date and
  fetch time, marked as such. With none, RateUnavailableError is raised.
- After a failure nothing is asked for PAUSE_AFTER_FAILURE, so an outage costs
  one short wait and not one per visitor.

Everything lives in memory in one process: a restart or a sleeping host forgets
the last good rates, and the next request asks the provider again.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Context, Decimal

from .provider import RateProviderError, fetch_latest

log = logging.getLogger(__name__)

CACHE_FOR = timedelta(hours=1)
PAUSE_AFTER_FAILURE = timedelta(seconds=60)

#: Market convention: the currency listed first is the base ("1 EUR = ... USD").
#: The same order as BASE_PRIORITY in lib/studio/quote.ts.
BASE_ORDER = ("EUR", "GBP", "AUD", "USD", "CAD", "CNY", "JPY", "INR")
_INVERSE = Context(prec=10)  # at most 12 decimals for these currencies: what the form keeps

Pair = tuple[str, str]
Fetch = Callable[[str, str, date], tuple[Decimal, date]]


class RateUnavailableError(Exception):
    """The provider failed and there is no earlier good rate."""


@dataclass(frozen=True)
class Observation:
    rate: Decimal
    rate_date: date
    fetched_at: datetime


@dataclass(frozen=True)
class LatestRate:
    base: str
    quote: str
    rate: Decimal  # units of quote per 1 base
    rate_date: date
    fetched_at: datetime
    last_good: bool  # the provider could not be asked: an earlier rate


def market_pair(a: str, b: str) -> Pair:
    return (a, b) if BASE_ORDER.index(a) < BASE_ORDER.index(b) else (b, a)


class RateBook:
    def __init__(
        self,
        fetch: Fetch = fetch_latest,
        clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
    ):
        self._fetch = fetch
        self._clock = clock
        self._good: dict[Pair, Observation] = {}
        self._paused_until: dict[Pair | None, datetime] = {}  # None: the whole provider
        self._guard = threading.Lock()
        self._locks: dict[Pair, threading.Lock] = {}

    def latest(self, base: str, quote: str) -> LatestRate:
        pair = market_pair(base, quote)
        seen, last_good = self._observe(pair)
        rate = seen.rate if pair == (base, quote) else _INVERSE.divide(Decimal(1), seen.rate)
        return LatestRate(base, quote, rate, seen.rate_date, seen.fetched_at, last_good)

    def _fresh(self, pair: Pair) -> Observation | None:
        good = self._good.get(pair)
        return good if good and self._clock() - good.fetched_at < CACHE_FOR else None

    def _paused(self, pair: Pair) -> bool:
        now = self._clock()
        return any(key in self._paused_until and now < self._paused_until[key] for key in (pair, None))

    def _observe(self, pair: Pair) -> tuple[Observation, bool]:
        if fresh := self._fresh(pair):
            return fresh, False
        with self._guard:
            lock = self._locks.setdefault(pair, threading.Lock())
        with lock:  # one call at a time per pair; the others use its answer
            if fresh := self._fresh(pair):
                return fresh, False
            good = self._good.get(pair)
            if not self._paused(pair):
                try:
                    rate, day = self._fetch(*pair, self._clock().date())
                    if good and day < good.rate_date:
                        raise RateProviderError("answer is older than the rate already held")
                except RateProviderError as exc:
                    log.warning("Reference rate %s/%s: %s", *pair, exc)
                    self._paused_until[None if exc.down else pair] = self._clock() + PAUSE_AFTER_FAILURE
                else:
                    self._good[pair] = Observation(rate, day, self._clock())
                    return self._good[pair], False
        if good is None:
            raise RateUnavailableError(f"{pair[0]}/{pair[1]}")
        return good, True


BOOK = RateBook()
