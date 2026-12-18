"""Currencies the Scenario Studio accepts: ISO 4217 codes and their minor units.

This is the financial source of truth for which currencies a request may use.
Countries, market names and flags are presentation data and live in the
frontend; they map onto these codes and never replace them.

Rates are entered manually (there is no live FX feed), so "supported" means the
Studio knows the currency's code, name and decimal places, not that it has a
rate for it.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

__all__ = ["Currency", "ExchangeRateQuote", "SUPPORTED_CURRENCIES", "is_supported", "minor_units"]


@dataclass(frozen=True)
class Currency:
    code: str  # ISO 4217 alphabetic code
    name: str
    minor_units: int  # decimal places used for amounts (ISO 4217)


SUPPORTED_CURRENCIES: dict[str, Currency] = {
    currency.code: currency
    for currency in (
        Currency("AUD", "Australian dollar", 2),
        Currency("CAD", "Canadian dollar", 2),
        Currency("CNY", "Chinese yuan", 2),
        Currency("EUR", "Euro", 2),
        Currency("GBP", "Pound sterling", 2),
        Currency("INR", "Indian rupee", 2),
        Currency("JPY", "Japanese yen", 0),
        Currency("USD", "US dollar", 2),
    )
}

# Which way the exchange rate is written:
#   source_per_target: units of SOURCE per 1 TARGET ("1 USD = 84 INR" for INR costs, USD sales)
#   target_per_source: units of TARGET per 1 SOURCE ("1 USD = 84 INR" for USD costs, INR sales)
ExchangeRateQuote = Literal["source_per_target", "target_per_source"]


def is_supported(code: str) -> bool:
    return code in SUPPORTED_CURRENCIES


def minor_units(code: str) -> int:
    """Decimal places for amounts in ``code`` (2 for a code that is not listed)."""
    currency = SUPPORTED_CURRENCIES.get(code)
    return currency.minor_units if currency else 2
