"""Engine adapter for Market Legends.

Runs the product's inputs through Scenario Studio's ``analyse_inputs`` (which
calls the protected engine, imported and never modified) twice: once as given
(base) and once under the stress case. Every margin on a card comes from those
two engine runs. This module only builds the stressed inputs and reads the
results; it never calculates profit itself.

Currency convention (Studio's, so a card always matches Studio): product cost
and other fixed costs are in the SOURCE (cost) currency; shipping/freight and
the selling price are in the TARGET (selling) currency.

Stress case (rules file, v1): freight +50% and the selling currency 5% weaker,
meaning one selling unit buys 5% less of the cost currency:
  * source_per_target quote (units of source per 1 target):  rate x 0.95
  * target_per_source quote (units of target per 1 source):  rate / 0.95
When both currencies are the same there is no exchange rate to move, so the
currency shock is skipped and the card says so.

Freight share of price is shipping cost / selling price, both inputs in the
selling currency (Studio's cost breakdown gives shares of total costs, not of
price, so it cannot be read from there).
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Literal

from ..studio.currencies import ExchangeRateQuote
from ..studio.service import ScenarioInputs, ScenarioResult, analyse_inputs
from .rules import Grade, Measures, Rules, grade, load_rules

__all__ = ["ForgeInput", "Forged", "StressCase", "forge", "stressed_rate"]

InputSource = Literal["entered", "saved", "demo"]


@dataclass(frozen=True, slots=True)
class ForgeInput:
    product_name: str
    destination: str
    source_currency: str
    target_currency: str
    quote: ExchangeRateQuote
    inputs: ScenarioInputs
    figures_confirmed: bool
    input_source: InputSource

    @property
    def same_currency(self) -> bool:
        return self.source_currency == self.target_currency

    @property
    def estimated(self) -> bool:
        """Unconfirmed figures, and the demo wallet always, count as estimated."""
        return self.input_source == "demo" or not self.figures_confirmed


@dataclass(frozen=True, slots=True)
class StressCase:
    freight_increase_percent: float
    currency_shock_applied: bool
    selling_currency_weaken_percent: float
    inputs: ScenarioInputs


@dataclass(frozen=True, slots=True)
class Forged:
    request: ForgeInput
    rules: Rules
    base: ScenarioResult
    stress: StressCase
    stressed: ScenarioResult
    freight_share_percent: float
    grade: Grade


def stressed_rate(rate: float, quote: ExchangeRateQuote, weaken_percent: float) -> float:
    """The exchange rate after the selling (target) currency weakens."""
    kept = 1 - weaken_percent / 100
    if quote == "source_per_target":
        return rate * kept
    return rate / kept


def _stress_case(request: ForgeInput, rules: Rules) -> StressCase:
    stress = rules.stress
    base = request.inputs
    shocked_rate = (
        base.exchange_rate
        if request.same_currency
        else stressed_rate(base.exchange_rate, request.quote, stress.selling_currency_weaken_percent)
    )
    inputs = replace(
        base,
        shipping_cost=base.shipping_cost * (1 + stress.freight_increase_percent / 100),
        exchange_rate=shocked_rate,
    )
    return StressCase(
        freight_increase_percent=stress.freight_increase_percent,
        currency_shock_applied=not request.same_currency,
        selling_currency_weaken_percent=stress.selling_currency_weaken_percent,
        inputs=inputs,
    )


def forge(request: ForgeInput, rules: Rules | None = None) -> Forged:
    """Run the engine on the base and stressed inputs, then grade the result.

    Raises the same errors as ``analyse_inputs`` (InvalidStudioInputError,
    InvalidUnitEconomicsInputError, NonFiniteOutputError) for inputs the
    engine rejects.
    """
    rules = rules or load_rules()
    base = analyse_inputs(request.inputs, "base", quote=request.quote)
    stress = _stress_case(request, rules)
    stressed = analyse_inputs(stress.inputs, "worst", quote=request.quote)

    freight_share = request.inputs.shipping_cost / request.inputs.selling_price * 100
    measures = Measures(
        base_margin_percent=base.profit_margin_percent,
        stressed_margin_percent=stressed.profit_margin_percent,
        freight_share_percent=freight_share,
        base_loss=base.status == "LOSS",
        stressed_loss=stressed.status == "LOSS",
    )
    return Forged(
        request=request,
        rules=rules,
        base=base,
        stress=stress,
        stressed=stressed,
        freight_share_percent=freight_share,
        grade=grade(measures, estimated=request.estimated, rules=rules),
    )
