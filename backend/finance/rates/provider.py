"""One call to Frankfurter (https://frankfurter.dev), and every check on its answer.

Frankfurter blends the reference rates central banks publish. It needs no key,
and only two currency codes are ever sent. Answer to GET /v2/rate/USD/INR::

    {"date": "2026-12-28", "base": "USD", "quote": "INR", "rate": 92.83}

which means 1 USD = 92.83 INR, for that date. Anything else raises: a rate is
never repaired, guessed or taken from another pair.
"""

from __future__ import annotations

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from decimal import Decimal

import httpx

SOURCE = "Frankfurter"
BASE_URL = "https://api.frankfurter.dev"
STEP_TIMEOUT_SECONDS = 3.0  # to connect, and between two pieces of the answer
TOTAL_TIMEOUT_SECONDS = 4.0  # for everything, however many addresses are tried
MAX_BYTES = 10_000
#: Frankfurter carries a rate forward for at most 14 days, so an older one is not "latest".
MAX_AGE = timedelta(days=14)
RATE_MIN, RATE_MAX = Decimal("0.000001"), Decimal(10_000_000)  # the Studio's own range


class RateProviderError(Exception):
    """No usable rate. ``down``: the provider itself is failing, not just this pair."""

    def __init__(self, message: str, *, down: bool = False):
        super().__init__(message)
        self.down = down


# httpx has no limit for a whole call (its connect timeout is per address, and
# looking up the name has none), so the call runs here and the caller stops
# waiting. A call left behind ends by itself soon after.
_CALLS = ThreadPoolExecutor(max_workers=4, thread_name_prefix="rates")


def fetch_latest(
    base: str, quote: str, today: date, transport: httpx.BaseTransport | None = None
) -> tuple[Decimal, date]:
    """Units of ``quote`` per 1 ``base``, and the date the rate is for."""
    call = _CALLS.submit(_ask, base, quote, today, transport)
    try:
        return call.result(TOTAL_TIMEOUT_SECONDS)
    except TimeoutError as exc:
        call.cancel()
        raise RateProviderError("no answer in time", down=True) from exc


def _ask(base: str, quote: str, today: date, transport: httpx.BaseTransport | None) -> tuple[Decimal, date]:
    deadline = time.monotonic() + TOTAL_TIMEOUT_SECONDS
    body = bytearray()
    try:
        with (
            httpx.Client(timeout=STEP_TIMEOUT_SECONDS, transport=transport) as client,
            client.stream("GET", f"{BASE_URL}/v2/rate/{base}/{quote}") as response,
        ):
            status = response.status_code
            if status != 200:
                raise RateProviderError(f"answered {status}", down=status == 429 or status >= 500)
            for chunk in response.iter_bytes():
                body += chunk
                if len(body) > MAX_BYTES:
                    raise RateProviderError("answer too large")
                if time.monotonic() > deadline:
                    raise RateProviderError("too slow", down=True)
    except httpx.TimeoutException as exc:
        raise RateProviderError("timed out", down=True) from exc
    except httpx.HTTPError as exc:
        raise RateProviderError("could not be reached", down=True) from exc
    return read_answer(bytes(body), base, quote, today)


def _no_constants(name: str) -> None:
    raise ValueError(f"{name} is not a rate")


def read_answer(body: bytes, base: str, quote: str, today: date) -> tuple[Decimal, date]:
    """The rate and its date, or RateProviderError when anything looks wrong."""
    try:
        # Decimals straight from the text, so the rate keeps exactly the digits published.
        data = json.loads(body, parse_float=Decimal, parse_int=Decimal, parse_constant=_no_constants)
    except (ValueError, ArithmeticError, RecursionError) as exc:
        raise RateProviderError("answer is not valid JSON") from exc
    if not isinstance(data, dict):
        raise RateProviderError("unexpected answer")
    if data.get("base") != base or data.get("quote") != quote:
        raise RateProviderError("answer is for another currency pair")
    rate = data.get("rate")
    if not isinstance(rate, Decimal) or not rate.is_finite() or not RATE_MIN <= rate <= RATE_MAX:
        raise RateProviderError("rate is missing or out of range")
    text = data.get("date")
    if not isinstance(text, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        raise RateProviderError("date is missing or malformed")
    try:
        day = date.fromisoformat(text)
    except ValueError as exc:
        raise RateProviderError("date does not exist") from exc
    if day > today:
        raise RateProviderError("date is in the future")
    if today - day > MAX_AGE:
        raise RateProviderError("date is too old to be the latest rate")
    return rate, day
