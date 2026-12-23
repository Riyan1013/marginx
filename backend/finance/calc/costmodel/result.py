"""Result of one cost model 2.0 run (docs/COST-MODEL.md sections 9 to 12).

Every money field is the **unrounded** ``Decimal`` value (amendment CM-1).
The ``display`` values are rounded for showing only; nothing is calculated
from them.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from ..costlines.vocab import Payer
from .vocab import BreakEvenPriceKind, BreakEvenRateKind, Code, ResultStatus


@dataclass(frozen=True)
class Line:
    """One cost line, per unit, in the selling currency."""

    key: str
    category: str
    payer: Payer
    amount: Decimal  # unrounded
    display: Decimal  # half-up to the minor unit
    counted: bool  # True when it reduces seller profit


@dataclass(frozen=True)
class BreakEvenPrice:
    kind: BreakEvenPriceKind
    price: Decimal | None = None  # x* rounded up to the next cent: the one shown
    exact: Decimal | None = None  # x* to 10 decimals, kept in the result data
    unrounded: Decimal | None = None  # x* at full precision


@dataclass(frozen=True)
class BreakEvenRate:
    kind: BreakEvenRateKind
    rate: Decimal | None = None  # unrounded
    display: Decimal | None = None  # 4 decimals
    exact: Decimal | None = None  # 10 decimals, kept in the result data
    cushion_percent: Decimal | None = None  # unrounded
    cushion_display: Decimal | None = None  # 2 decimals


@dataclass(frozen=True)
class Warning:
    code: Code
    message: str


@dataclass(frozen=True)
class Display:
    """Rounded values for showing (half-up, CM-1)."""

    price: Decimal
    price_without_tax: Decimal
    sales_tax: Decimal
    payout: Decimal
    profit_if_kept: Decimal
    returned_result: Decimal
    returns_line: Decimal
    expected_profit: Decimal
    margin_percent: Decimal
    margin_with_tax_percent: Decimal
    home_profit: Decimal | None


@dataclass(frozen=True)
class CostModelResult:
    calculation_version: str
    rate_source: str | None  # "typed" when a rate is used; None when none is
    rate_entered_on: date | None
    includes_provider_margin: bool
    selling_currency: str
    home_currency: str

    lines: tuple[Line, ...]
    price: Decimal
    price_without_tax: Decimal
    sales_tax: Decimal
    payout: Decimal
    fx_fee: Decimal
    profit_if_kept: Decimal
    returned_payout: Decimal
    returned_result: Decimal
    returns_line: Decimal
    expected_profit: Decimal
    margin_percent: Decimal
    margin_with_tax_percent: Decimal
    home_profit: Decimal | None

    break_even_price: BreakEvenPrice
    break_even_rate: BreakEvenRate

    status: ResultStatus
    status_note: str | None  # "Loss of less than 0.01" when a loss displays as 0.00
    warnings: tuple[Warning, ...]
    rounded_for_display: bool
    display: Display

    def line(self, key: str) -> Line:
        for item in self.lines:
            if item.key == key:
                return item
        raise KeyError(key)
