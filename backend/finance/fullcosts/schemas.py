"""Request and response models for POST /api/v1/cost-model/evaluate.

The request carries inputs only. Numbers are decimal strings ("36.50"), read
with the project's grammar, so nothing passes through floating point. Percentages
are typed as percentages ("12" for 12%). Unknown fields are refused, and so is
any field the chosen selling method does not use (see ``service``), so a
value hidden on the screen can never slip into a result.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StrictBool
from pydantic.alias_generators import to_camel

from ..calc.costmodel import FeeBase, Quote
from ..calc.money import DecimalKind, MoneyError, parse_decimal


class SellingMethod(StrEnum):
    IN_US_DAP = "IN_US_DAP"  # India -> USA, the buyer pays duty
    IN_US_DDP = "IN_US_DDP"  # India -> USA, the seller pays duty
    GB_GB_SELLER_VAT = "GB_GB_SELLER_VAT"  # UK -> UK, the seller handles VAT
    GB_GB_MARKETPLACE_VAT = "GB_GB_MARKETPLACE_VAT"  # UK -> UK, the marketplace handles VAT

    @property
    def is_india(self) -> bool:
        return self in (SellingMethod.IN_US_DAP, SellingMethod.IN_US_DDP)


RATE_MIN, RATE_MAX = Decimal("0.000001"), Decimal(10_000_000)


def _money(value: object) -> Decimal:
    try:
        return parse_decimal(value, DecimalKind.MONEY)
    except MoneyError as exc:
        raise ValueError("Enter a number from 0 to 1,000,000,000,000, with at most 6 decimals") from exc


def _rate(value: object) -> Decimal:
    message = "Enter an exchange rate between 0.000001 and 10,000,000"  # Studio's own range
    try:
        rate = parse_decimal(value, DecimalKind.FX_RATE)
    except MoneyError as exc:
        raise ValueError(message) from exc
    if not RATE_MIN <= rate <= RATE_MAX:
        raise ValueError(message)
    return rate


def _percent(maximum: int, *, inclusive: bool = True):
    def parse(value: object) -> Decimal:
        number = _money(value)
        if number > maximum or (number == maximum and not inclusive):
            raise ValueError(f"Must be {'at most' if inclusive else 'below'} {maximum}%")
        return number

    return parse


Money = Annotated[Decimal, BeforeValidator(_money)]
Rate = Annotated[Decimal, BeforeValidator(_rate)]
Percent = Annotated[Decimal, BeforeValidator(_percent(100))]
PercentBelow100 = Annotated[Decimal, BeforeValidator(_percent(100, inclusive=False))]
#: Duty can be above 100%. 1,000% is the evaluator's own limit.
DutyPercent = Annotated[Decimal, BeforeValidator(_percent(1000))]
Units = Annotated[int, Field(strict=True, ge=1, le=1_000_000)]
CostCurrencyCode = Literal["INR", "USD", "GBP"]


class _Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


class FullCostsRequest(_Model):
    selling_method: SellingMethod

    # ---- main form
    price: Money  # US: without tax. UK: including VAT
    vat_rate_percent: PercentBelow100 | None = None
    product_cost: Money  # INR for India methods, GBP for UK methods
    freight: Money | None = None
    freight_currency: CostCurrencyCode | None = None
    fulfilment: Money | None = None
    marketplace_fee_percent: Percent
    payment_fee_percent: Percent
    exchange_rate: Rate | None = None
    exchange_rate_quote: Quote | None = None
    rate_includes_margin: StrictBool | None = None
    rate_entered_on: date | None = None
    fx_fee_percent: PercentBelow100 | None = None
    return_rate_percent: Percent
    customs_value: Money | None = None
    duty_rate_percent: DutyPercent | None = None

    # ---- more costs
    other_costs: Money | None = None
    other_costs_currency: CostCurrencyCode | None = None
    packaging: Money | None = None
    packaging_currency: CostCurrencyCode | None = None
    insurance: Money | None = None
    insurance_percent: Percent | None = None  # of the customs value
    brokerage_per_shipment: Money | None = None
    units_per_shipment: Units | None = None
    marketplace_fee_per_order: Money | None = None
    payment_fee_per_order: Money | None = None
    units_per_order: Units | None = None
    advertising_per_unit: Money | None = None
    advertising_percent: Percent | None = None  # of the price without tax
    refund_percent: Percent | None = None  # default 100
    fee_refund_percent: Percent | None = None  # default 100
    return_shipping: Money | None = None
    recovered_value: Money | None = None
    fee_base: FeeBase | None = None
    home_currency: Literal["GBP", "INR", "USD", "EUR"] | None = None


# --------------------------------------------------------------------------
# Response. Money and percentages are decimal strings, already rounded for
# display by the evaluator; ``exact`` values are the unrounded ones.
# --------------------------------------------------------------------------

class BreakEvenPriceOut(_Model):
    possible: bool
    price: str | None = None  # rounded up to the next cent
    exact: str | None = None  # 10 decimals


class BreakEvenRateOut(_Model):
    kind: Literal["rate", "not_applicable", "unreachable"]
    rate: str | None = None
    cushion_percent: str | None = None


class ResultOut(_Model):
    profit: str
    profit_exact: str
    status: Literal["PROFITABLE", "BREAK_EVEN", "LOSS"]
    status_note: str | None
    margin_percent: str  # on the price without tax
    margin_with_tax_percent: str
    break_even_price: BreakEvenPriceOut
    break_even_rate: BreakEvenRateOut
    home_profit: str | None  # None when the payout is not converted
    price: str
    price_without_tax: str
    tax_in_price: str
    payout: str
    profit_if_kept: str
    returned_result: str
    rounded_for_display: bool


class LineOut(_Model):
    key: str
    label: str
    amount: str
    rule: str
    base: str


class BuyerCostOut(_Model):
    """A cost the buyer pays. ``amount`` is None when it was not calculated."""

    key: str
    label: str
    amount: str | None
    rule: str
    base: str
    explanation: str


class QuickEstimateOut(_Model):
    calculation_version: str
    profit: str
    margin_percent: str
    break_even_price: str | None  # None when no price breaks even


class StepOut(_Model):
    """One step from the quick estimate to the profit after full costs. The displayed
    amounts add up exactly: ``after`` is the running total."""

    key: str
    kind: Literal["start", "change", "end"]
    label: str
    detail: str
    amount: str
    after: str


class MessageOut(_Model):
    code: str
    message: str


class AssumptionOut(_Model):
    text: str
    important: bool  # always shown; the rest sit behind "See all assumptions"


class FullCostsResponse(_Model):
    calculation_version: str
    selling_method: SellingMethod
    selling_currency: str
    home_currency: str
    exchange_rate_quote: Quote | None
    exchange_rate: str | None
    rate_source: str | None
    rate_entered_on: date | None
    includes_provider_margin: bool
    result: ResultOut
    lines: list[LineOut]
    not_your_cost: list[BuyerCostOut]
    quick_estimate: QuickEstimateOut
    steps: list[StepOut]
    difference: str  # quick estimate minus profit after full costs, as displayed
    reasons: list[MessageOut]
    warnings: list[MessageOut]
    assumptions: list[AssumptionOut]  # important ones first
    notice: str
