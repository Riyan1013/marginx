"""Scenario Studio analysis: pure, framework-free, deterministic.

Wraps ``finance.engine.calculate_unit_economics`` (imported, never modified)
and adds FX conversion, Best/Base/Worst scenario merging and the break-even
exchange rate.

CONVENTIONS
-----------
``exchange_rate`` is written in one of two quotes (``quote``, see
:mod:`.currencies`), so a user can type the rate the way the market quotes it:

* ``source_per_target`` (default): units of SOURCE per one unit of TARGET.
  INR costs sold in USD at "1 USD = 84 INR" is ``exchange_rate = 84``.
  Source-currency amounts convert to the target currency by DIVISION::

      converted = source_amount / exchange_rate

* ``target_per_source``: units of TARGET per one unit of SOURCE.
  USD costs sold in INR at "1 USD = 84 INR" is ``exchange_rate = 84``.
  Source-currency amounts convert by MULTIPLICATION::

      converted = source_amount * exchange_rate

Both describe the same conversion (one rate is the reciprocal of the other);
the quote only decides which number the user types and in which terms the
break-even rate, the cushion and the sensitivity steps are reported.

Field currencies: ``product_cost`` and ``other_fixed_costs`` are in the source
currency; ``shipping_cost`` and ``selling_price`` are in the target currency;
fees are percentages of the selling price.

FORMULAS (per scenario; S = product_cost + other_fixed_costs in the source
currency, T = shipping_cost, x = selling_price, r = exchange_rate, and
f = (platform_fee_percent + payment_fee_percent) / 100)
------------------------------------------------------------------------
Everything except the break-even exchange rate comes from the engine, fed the
converted costs: total costs, net profit, margin and break-even price.

Break-even exchange rate (net profit = 0), with D = x * (1 - f) - T::

    source_per_target:  D - S / r = 0    =>    r* = S / D
    target_per_source:  D - S * r = 0    =>    r* = D / S

It exists only when S > 0 and D > 0. If S = 0 it is not applicable (the
exchange rate does not affect profit); if D is not positive the scenario loses
money at every exchange rate ("unreachable").

The cushion is how far the rate can move AGAINST the seller, as a percentage of
the current rate, before profit reaches zero (the source currency
strengthening). Under ``source_per_target`` that is the rate falling:
``(r - r*) / r * 100``; under ``target_per_source`` the rate rising:
``(r* - r) / r * 100``. Negative when the scenario already loses money at the
current rate.

Status follows FINANCIAL-ENGINE section 12: PROFITABLE / BREAK_EVEN / LOSS,
with a tolerance of 1e-9 * selling_price on net profit so floating-point
noise around zero is reported as BREAK_EVEN.

PRECISION: float64, like the engine. No rounding happens here; rounding is a
presentation concern.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass, fields, replace
from typing import Literal

from ..engine import BreakEvenPrice as _EngineBreakEvenPrice
from ..engine import calculate_unit_economics
from .currencies import ExchangeRateQuote

__all__ = [
    "BreakEvenFx",
    "DEFAULT_QUOTE",
    "BreakEvenPriceResult",
    "CostLine",
    "INPUT_FIELDS",
    "InvalidStudioInputError",
    "ScenarioInputs",
    "ScenarioResult",
    "StudioAnalysis",
    "Summary",
    "analyse_inputs",
    "analyse_scenarios",
]

ScenarioKey = Literal["best", "base", "worst"]
Status = Literal["PROFITABLE", "BREAK_EVEN", "LOSS"]
FxKind = Literal["rate", "unreachable", "not_applicable"]

_STATUS_TOLERANCE = 1e-9  # relative to the selling price

DEFAULT_QUOTE: ExchangeRateQuote = "source_per_target"


class InvalidStudioInputError(ValueError):
    """An input violates a Studio rule the engine does not check."""


@dataclass(frozen=True)
class ScenarioInputs:
    """The seven per-unit variables of one scenario (see module docstring)."""

    product_cost: float
    other_fixed_costs: float
    shipping_cost: float
    selling_price: float
    platform_fee_percent: float
    payment_fee_percent: float
    exchange_rate: float


INPUT_FIELDS: tuple[str, ...] = tuple(f.name for f in fields(ScenarioInputs))


@dataclass(frozen=True)
class CostLine:
    """One line of the cost breakdown, in the target currency."""

    key: str
    label: str
    amount: float
    share_percent: float  # share of total costs


@dataclass(frozen=True)
class BreakEvenPriceResult:
    """Engine break-even selling price: a price, or impossible with a reason."""

    possible: bool
    price: float | None = None
    reason: str | None = None


@dataclass(frozen=True)
class BreakEvenFx:
    """Break-even exchange rate: ``rate`` (with cushion), or why there is none."""

    kind: FxKind
    rate: float | None = None
    cushion_percent: float | None = None


@dataclass(frozen=True)
class ScenarioResult:
    key: ScenarioKey
    inputs: ScenarioInputs  # effective values after merging overrides
    changed_fields: tuple[str, ...]  # overridden AND different from base
    converted_product_cost: float  # target currency
    converted_other_fixed_costs: float  # target currency
    revenue: float
    cost_breakdown: tuple[CostLine, ...]
    total_costs: float
    net_profit: float
    profit_margin_percent: float
    status: Status
    break_even_price: BreakEvenPriceResult
    break_even_fx: BreakEvenFx


@dataclass(frozen=True)
class Summary:
    profitable_count: int
    worst_case_status: Status
    margin_min_percent: float
    margin_max_percent: float


@dataclass(frozen=True)
class StudioAnalysis:
    scenarios: dict[str, ScenarioResult]  # keys: best, base, worst
    summary: Summary
    quote: ExchangeRateQuote = DEFAULT_QUOTE


def analyse_scenarios(
    *,
    base: ScenarioInputs,
    best_overrides: Mapping[str, float | None] | None,
    worst_overrides: Mapping[str, float | None] | None,
    quote: ExchangeRateQuote = DEFAULT_QUOTE,
) -> StudioAnalysis:
    """Analyse Best, Base and Worst.

    ``base`` carries all seven variables. Overrides are partial: a missing or
    ``None`` value inherits from base (FINANCIAL-ENGINE section 13: only
    explicitly modified variables change).

    ``quote`` says how every scenario's ``exchange_rate`` is written.

    :raises InvalidStudioInputError: unknown override field, unknown quote, or a
        non-finite or non-positive exchange rate.
    :raises finance.engine.InvalidUnitEconomicsInputError: engine rules
        (negative costs or fees, non-positive price).
    :raises finance.engine.NonFiniteOutputError: float overflow.
    """
    _validate_quote(quote)
    scenarios: dict[str, ScenarioResult] = {}
    for key, overrides in (
        ("best", best_overrides),
        ("base", None),
        ("worst", worst_overrides),
    ):
        inputs, changed = _merge(base, overrides)
        scenarios[key] = _analyse_one(key, inputs, changed, quote)  # type: ignore[arg-type]

    return StudioAnalysis(scenarios=scenarios, summary=_summarise(scenarios), quote=quote)


def analyse_inputs(
    inputs: ScenarioInputs, key: ScenarioKey = "base", *, quote: ExchangeRateQuote = DEFAULT_QUOTE
) -> ScenarioResult:
    """Analyse one fully specified scenario (no override merging).

    Same rules and errors as :func:`analyse_scenarios`; used by the
    sensitivity analysis to re-run the engine with one variable changed.
    """
    _validate_quote(quote)
    return _analyse_one(key, inputs, (), quote)


def _merge(
    base: ScenarioInputs, overrides: Mapping[str, float | None] | None
) -> tuple[ScenarioInputs, tuple[str, ...]]:
    overrides = overrides or {}
    unknown = sorted(set(overrides) - set(INPUT_FIELDS))
    if unknown:
        raise ValueError(f"unknown override field(s): {', '.join(unknown)}")

    changes: dict[str, float] = {}
    for name in INPUT_FIELDS:  # fixed order => deterministic changed_fields
        value = overrides.get(name)
        if value is not None and value != getattr(base, name):
            changes[name] = value
    return replace(base, **changes), tuple(changes)


def _validate_rate(rate: float) -> None:
    if isinstance(rate, bool) or not isinstance(rate, (int, float)):
        raise InvalidStudioInputError(f"exchange_rate must be a number (received {rate!r})")
    if not math.isfinite(rate) or rate <= 0:
        raise InvalidStudioInputError(
            f"exchange_rate must be a finite number > 0 (received {rate!r})"
        )


def _validate_quote(quote: str) -> None:
    if quote not in ("source_per_target", "target_per_source"):
        raise InvalidStudioInputError(f"unknown exchange-rate quote {quote!r}")


def _to_target(source_amount: float, rate: float, quote: ExchangeRateQuote) -> float:
    """Convert a source-currency amount to the target currency (module docstring)."""
    if quote == "source_per_target":
        return source_amount / rate
    return source_amount * rate


def _analyse_one(
    key: ScenarioKey, inputs: ScenarioInputs, changed: tuple[str, ...], quote: ExchangeRateQuote
) -> ScenarioResult:
    _validate_rate(inputs.exchange_rate)

    converted_product = _to_target(inputs.product_cost, inputs.exchange_rate, quote)
    converted_other = _to_target(inputs.other_fixed_costs, inputs.exchange_rate, quote)

    engine = calculate_unit_economics(
        product_cost=converted_product,
        shipping_cost=inputs.shipping_cost,
        other_fixed_costs=converted_other,
        selling_price=inputs.selling_price,
        platform_fee_percent=inputs.platform_fee_percent,
        payment_fee_percent=inputs.payment_fee_percent,
    )

    total = engine.total_costs
    amounts = (
        ("productCost", "Product cost", converted_product),
        ("otherFixedCosts", "Other fixed costs", converted_other),
        ("shipping", "Shipping", inputs.shipping_cost),
        ("platformFee", "Platform fee", engine.platform_fee_amount),
        ("paymentFee", "Payment fee", engine.payment_processing_fee_amount),
    )
    breakdown = tuple(
        CostLine(
            key=line_key,
            label=label,
            amount=amount,
            share_percent=(amount / total * 100) if total > 0 else 0.0,
        )
        for line_key, label, amount in amounts
    )

    return ScenarioResult(
        key=key,
        inputs=inputs,
        changed_fields=changed,
        converted_product_cost=converted_product,
        converted_other_fixed_costs=converted_other,
        revenue=inputs.selling_price,
        cost_breakdown=breakdown,
        total_costs=total,
        net_profit=engine.net_profit_per_unit,
        profit_margin_percent=engine.profit_margin_percent,
        status=_status(engine.net_profit_per_unit, inputs.selling_price),
        break_even_price=_break_even_price(engine.break_even_selling_price),
        break_even_fx=_break_even_fx(inputs, quote),
    )


def _status(net_profit: float, selling_price: float) -> Status:
    tolerance = _STATUS_TOLERANCE * selling_price
    if net_profit > tolerance:
        return "PROFITABLE"
    if net_profit < -tolerance:
        return "LOSS"
    return "BREAK_EVEN"


def _break_even_price(engine_result: object) -> BreakEvenPriceResult:
    if isinstance(engine_result, _EngineBreakEvenPrice):
        return BreakEvenPriceResult(possible=True, price=engine_result.price)
    return BreakEvenPriceResult(possible=False, reason=engine_result.reason)  # type: ignore[attr-defined]


def _break_even_fx(inputs: ScenarioInputs, quote: ExchangeRateQuote) -> BreakEvenFx:
    source_costs = inputs.product_cost + inputs.other_fixed_costs
    if source_costs == 0:
        return BreakEvenFx(kind="not_applicable")

    fee_rate = (inputs.platform_fee_percent + inputs.payment_fee_percent) / 100
    net_revenue_after_target_costs = (
        inputs.selling_price * (1 - fee_rate) - inputs.shipping_cost
    )
    if net_revenue_after_target_costs <= 0:
        return BreakEvenFx(kind="unreachable")

    if quote == "source_per_target":
        rate = source_costs / net_revenue_after_target_costs
    else:
        rate = net_revenue_after_target_costs / source_costs
    if not math.isfinite(rate) or rate <= 0:
        return BreakEvenFx(kind="unreachable")

    current = inputs.exchange_rate
    # How far the rate can move against the seller (the source currency strengthening).
    adverse_move = current - rate if quote == "source_per_target" else rate - current
    cushion = adverse_move / current * 100
    return BreakEvenFx(kind="rate", rate=rate, cushion_percent=cushion)


def _summarise(scenarios: Mapping[str, ScenarioResult]) -> Summary:
    margins = [s.profit_margin_percent for s in scenarios.values()]
    return Summary(
        profitable_count=sum(s.status == "PROFITABLE" for s in scenarios.values()),
        worst_case_status=scenarios["worst"].status,
        margin_min_percent=min(margins),
        margin_max_percent=max(margins),
    )
