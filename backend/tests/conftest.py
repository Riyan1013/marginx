"""Shared test setup: every test starts with empty rate-limit counters, so
the limits never leak from one test into another."""

import pytest

from finance.safety import reset_limits


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    reset_limits()
    yield
    reset_limits()
