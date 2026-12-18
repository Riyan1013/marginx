"""Engine facts the AI Analyst may cite, each with a stable id.

Built only from engine output (Studio analysis + base-scenario sensitivity).
Values are formatted here, on the server, so the text a user reads for a fact
is exactly the engine's number rounded for display (half-up; money to the
currency's decimal places, percentages to 1 decimal, exchange rates to 2
decimals or, below 1, to 4 significant digits), never something a model wrote.

Fact ids contain no digits (the grounding check rejects any digit outside a
placeholder, so ids must not be mistaken for numbers).

EXCHANGE-RATE DIRECTION. The rate is written as "Q per B": units of the quoted
currency Q per one unit of the base currency B (``fx.quote``). With the default
``source_per_target`` quote Q is the source currency (INR per USD for INR costs
sold in USD); with ``target_per_source`` Q is the target currency (INR per USD
for USD costs sold in INR). Either way a higher rate is a weaker Q. The AI may
not describe which way the rate moves in its own words, so direction comes from
facts too, each derived from engine output, never assumed:

* ``fx.direction``: how Base profit responds, read from the engine's
  sensitivity run of the exchange rate (profit at the rate moved down vs up);
* ``fx.lower_rate`` / ``fx.higher_rate`` and their ``..._profit`` facts: those
  two engine runs;
* ``<scenario>.break_even_move``: whether the rate must fall or rise from its
  current value to reach the engine's break-even rate (a comparison of the
  two engine values).
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from ..studio.currencies import ExchangeRateQuote, minor_units
from ..studio.sensitivity import Sensitivity
from ..studio.service import ScenarioResult, StudioAnalysis

__all__ = ["Fact", "build_facts", "format_money", "format_percent", "format_rate", "format_rate_percent"]

_SYMBOLS = {"USD": "$", "EUR": "€", "GBP": "£", "INR": "₹", "JPY": "¥", "CNY": "CN¥", "AUD": "A$", "CAD": "CA$"}
_STATUS_TEXT = {"PROFITABLE": "profitable", "BREAK_EVEN": "break-even", "LOSS": "loss-making"}
_SCENARIO_NAMES = {"best": "Best", "base": "Base", "worst": "Worst"}
_ORDINALS = ("first", "second", "third")
_DRIVER_LABELS = {
    "product_cost": "product cost",
    "other_fixed_costs": "other fixed costs",
    "shipping_cost": "shipping cost",
    "selling_price": "selling price",
    "platform_fee_percent": "platform fee",
    "payment_fee_percent": "payment fee",
    "exchange_rate": "exchange rate",
}


@dataclass(frozen=True)
class Fact:
    id: str
    label: str  # what the fact is, for the model and for the UI tooltip
    display: str  # the exact text shown to the user
    value: float | None = None  # unrounded engine value (None for text facts)
    # For a rate-move fact (the cushion): "down"/"up", the way the rate moves
    # that the fact measures. Lets the grounding check accept agreeing words.
    direction: str | None = None


def _round(value: float, places: int) -> Decimal:
    quantum = Decimal(1).scaleb(-places)
    rounded = Decimal(repr(value)).quantize(quantum, rounding=ROUND_HALF_UP)
    return rounded if rounded != 0 else abs(rounded)  # never "-0.00"


def format_money(value: float, currency: str) -> str:
    places = minor_units(currency)
    amount = _round(value, places)
    sign = "-" if amount < 0 else ""
    symbol = _SYMBOLS.get(currency)
    number = f"{abs(amount):,.{places}f}"
    return f"{sign}{symbol}{number}" if symbol else f"{sign}{currency} {number}"


def format_percent(value: float, places: int = 1) -> str:
    return f"{_round(value, places):.{places}f}%"


def format_rate_percent(value: float) -> str:
    """An input rate as typed: up to 2 decimals, trailing zeros dropped ("12%", "2.9%")."""
    return f"{_round(value, 2).normalize():f}%"


def format_rate(rate: float, quoted: str, base: str) -> str:
    """A rate as "<number> <quoted> per <base>" ("60.89 INR per USD", "0.01190 USD per INR")."""
    return f"{_rate_number(rate)} {quoted} per {base}"


def _rate_number(rate: float) -> str:
    """2 decimals from 1 up; below 1, 4 significant digits so small rates stay distinct."""
    if rate == 0 or abs(rate) >= 1:
        return f"{_round(rate, 2):,.2f}"
    places = 3 - Decimal(repr(abs(rate))).adjusted()  # adjusted() = floor(log10)
    return f"{_round(rate, places):,.{places}f}"


@dataclass(frozen=True)
class _Quote:
    """How the rate is written: units of ``quoted`` per one unit of ``base``."""

    quoted: str
    base: str
    cushion_direction: str  # the way the rate moves against the seller

    @classmethod
    def of(cls, quote: ExchangeRateQuote, source: str, target: str) -> "_Quote":
        if quote == "source_per_target":
            return cls(quoted=source, base=target, cushion_direction="down")
        return cls(quoted=target, base=source, cushion_direction="up")

    @property
    def name(self) -> str:
        return f"{self.quoted} per {self.base}"

    def rate(self, value: float) -> str:
        return format_rate(value, self.quoted, self.base)


def _break_even_move(s: ScenarioResult, rate: float, q: _Quote) -> str:
    """Which way the rate must move from its current value to the break-even rate."""
    current = s.inputs.exchange_rate
    if s.status == "BREAK_EVEN" or current == rate:
        return f"at the current exchange rate of {q.rate(current)}"
    if current > rate:
        return f"if the exchange rate falls from {_rate_number(current)} to {q.rate(rate)} (a stronger {q.quoted})"
    return f"if the exchange rate rises from {_rate_number(current)} to {q.rate(rate)} (a weaker {q.quoted})"


def _fx_direction_facts(sensitivity: Sensitivity, source: str, target: str, q: _Quote) -> list[Fact]:
    """Direction facts from the engine's exchange-rate sensitivity run (Base scenario)."""
    driver = next(d for d in sensitivity.drivers if d.field == "exchange_rate")
    tolerance = 1e-9 * max(1.0, sensitivity.baseline.inputs.selling_price)
    change = driver.high_net_profit - driver.low_net_profit
    weaker, stronger = f"a weaker {q.quoted}", f"a stronger {q.quoted}"
    if change > tolerance:
        direction = f"profit rises when the {q.name} rate rises ({weaker}) and falls when the rate falls ({stronger})"
    elif change < -tolerance:
        direction = f"profit falls when the {q.name} rate rises ({weaker}) and rises when the rate falls ({stronger})"
    else:
        direction = f"profit does not change with the exchange rate (no {source} costs)"
    money = lambda value: format_money(value, target)  # noqa: E731
    return [
        Fact("fx.quote", "How the exchange rate is quoted", f"{q.name} (a higher rate means {weaker}, a lower rate {stronger})"),
        Fact("fx.direction", "How Base profit responds to the exchange rate (engine sensitivity run)", direction),
        Fact("fx.lower_rate", f"Base exchange rate moved down by the sensitivity step ({stronger})", q.rate(driver.low_value), driver.low_value),
        Fact("fx.lower_rate_profit", "Base net profit per unit at the lower exchange rate", money(driver.low_net_profit), driver.low_net_profit),
        Fact("fx.higher_rate", f"Base exchange rate moved up by the sensitivity step ({weaker})", q.rate(driver.high_value), driver.high_value),
        Fact("fx.higher_rate_profit", "Base net profit per unit at the higher exchange rate", money(driver.high_net_profit), driver.high_net_profit),
    ]


def _scenario_facts(key: str, s: ScenarioResult, source: str, target: str, q: _Quote) -> list[Fact]:
    name = _SCENARIO_NAMES[key]
    money = lambda value: format_money(value, target)  # noqa: E731
    lines = {line.key: line for line in s.cost_breakdown}
    largest = max(s.cost_breakdown, key=lambda line: line.amount)

    facts = [
        Fact(f"{key}.selling_price", f"{name} selling price per unit", money(s.inputs.selling_price), s.inputs.selling_price),
        Fact(f"{key}.shipping_cost", f"{name} shipping cost per unit", money(s.inputs.shipping_cost), s.inputs.shipping_cost),
        Fact(f"{key}.exchange_rate", f"{name} exchange rate", q.rate(s.inputs.exchange_rate), s.inputs.exchange_rate),
        Fact(f"{key}.product_cost", f"{name} product cost converted to {target}", money(s.converted_product_cost), s.converted_product_cost),
        Fact(f"{key}.other_costs", f"{name} other fixed costs converted to {target}", money(s.converted_other_fixed_costs), s.converted_other_fixed_costs),
        Fact(f"{key}.platform_fee", f"{name} platform fee per unit", money(lines["platformFee"].amount), lines["platformFee"].amount),
        Fact(f"{key}.payment_fee", f"{name} payment fee per unit", money(lines["paymentFee"].amount), lines["paymentFee"].amount),
        Fact(f"{key}.total_costs", f"{name} total costs per unit", money(s.total_costs), s.total_costs),
        Fact(f"{key}.net_profit", f"{name} net profit per unit", money(s.net_profit), s.net_profit),
        Fact(f"{key}.margin", f"{name} profit margin", format_percent(s.profit_margin_percent), s.profit_margin_percent),
        Fact(f"{key}.status", f"{name} outcome", _STATUS_TEXT[s.status]),
        Fact(f"{key}.largest_cost", f"{name} largest cost line", largest.label.lower()),
        Fact(f"{key}.largest_cost_share", f"{name} largest cost line's share of total costs", format_percent(largest.share_percent), largest.share_percent),
    ]

    price = s.break_even_price
    if price.possible and price.price is not None:
        facts.append(Fact(f"{key}.break_even_price", f"{name} break-even selling price", money(price.price), price.price))
    else:
        facts.append(Fact(f"{key}.break_even_price", f"{name} break-even selling price", "not reachable (fees take the whole price)"))

    fx = s.break_even_fx
    if fx.kind == "rate" and fx.rate is not None and fx.cushion_percent is not None:
        facts.append(Fact(f"{key}.break_even_rate", f"{name} break-even exchange rate", q.rate(fx.rate), fx.rate))
        adverse, back = ("fall", "rise") if q.cushion_direction == "down" else ("rise", "fall")
        facts.append(
            Fact(
                f"{key}.fx_cushion",
                f"How far the {q.name} rate can {adverse} in the {name} scenario before profit reaches zero, "
                f"as a share of the current rate (negative: already losing; the rate would have to {back})",
                format_percent(fx.cushion_percent),
                fx.cushion_percent,
                direction=q.cushion_direction,
            )
        )
        facts.append(
            Fact(
                f"{key}.break_even_move",
                f"Which way the {name} exchange rate must move for profit to reach zero",
                _break_even_move(s, fx.rate, q),
            )
        )
    elif fx.kind == "unreachable":
        facts.append(Fact(f"{key}.break_even_rate", f"{name} break-even exchange rate", "none: loses money at every exchange rate"))
    else:
        facts.append(Fact(f"{key}.break_even_rate", f"{name} break-even exchange rate", f"not applicable: no {source} costs"))
    return facts


def build_facts(
    *,
    product_name: str | None,
    source_currency: str,
    target_currency: str,
    analysis: StudioAnalysis,
    sensitivity: Sensitivity,
) -> dict[str, Fact]:
    """All citable facts, keyed by id, in a stable order."""
    q = _Quote.of(analysis.quote, source_currency, target_currency)
    base = analysis.scenarios["base"]
    facts: list[Fact] = [
        Fact("product.name", "Product name (user-entered text)", product_name or "this product"),
        Fact("base.product_cost_source", f"Base product cost in {source_currency}", format_money(base.inputs.product_cost, source_currency), base.inputs.product_cost),
        Fact("base.other_costs_source", f"Base other fixed costs in {source_currency}", format_money(base.inputs.other_fixed_costs, source_currency), base.inputs.other_fixed_costs),
        Fact("base.platform_fee_percent", "Platform fee rate", format_rate_percent(base.inputs.platform_fee_percent), base.inputs.platform_fee_percent),
        Fact("base.payment_fee_percent", "Payment fee rate", format_rate_percent(base.inputs.payment_fee_percent), base.inputs.payment_fee_percent),
    ]
    for key in ("best", "base", "worst"):
        facts.extend(_scenario_facts(key, analysis.scenarios[key], source_currency, target_currency, q))

    summary = analysis.summary
    facts += [
        Fact("summary.profitable_count", "Scenarios that are profitable", f"{summary.profitable_count} of 3", summary.profitable_count),
        Fact("summary.margin_min", "Lowest margin across scenarios", format_percent(summary.margin_min_percent), summary.margin_min_percent),
        Fact("summary.margin_max", "Highest margin across scenarios", format_percent(summary.margin_max_percent), summary.margin_max_percent),
    ]
    facts += _fx_direction_facts(sensitivity, source_currency, target_currency, q)
    facts += [
        Fact("drivers.step", "How far each input was moved in the sensitivity test (Base scenario)", format_rate_percent(sensitivity.step_percent), sensitivity.step_percent),
    ]
    for ordinal, driver in zip(_ORDINALS, sensitivity.drivers):
        facts.append(Fact(f"drivers.{ordinal}.name", f"The {ordinal} biggest profit driver (Base)", _DRIVER_LABELS[driver.field]))
        facts.append(
            Fact(
                f"drivers.{ordinal}.swing",
                f"Profit difference between moving the {ordinal} driver down and up (Base)",
                format_money(driver.swing, target_currency),
                driver.swing,
            )
        )
    return {fact.id: fact for fact in facts}
