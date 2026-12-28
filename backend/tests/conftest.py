"""Shared test setup: every test starts with empty rate-limit counters, so
the limits never leak from one test into another, and with an exchange-rate
book that fails the test if anything asks the real provider."""

import pytest

from finance.rates import service as rates
from finance.safety import reset_limits


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    reset_limits()
    yield
    reset_limits()


@pytest.fixture(autouse=True)
def _no_real_rate_provider(monkeypatch):
    def refuse(base, quote, today):
        raise AssertionError(f"a test asked the real rate provider for {base}/{quote}")

    monkeypatch.setattr(rates, "BOOK", rates.RateBook(fetch=refuse))
