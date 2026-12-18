"""Sensitivity analysis for one Studio scenario: pure, deterministic.

Answers "which assumption moves my profit most?" and "how does profit change
with the exchange rate?". It does NO financial arithmetic of its own: every
figure is a normal :func:`service.analyse_inputs` run (the legacy engine plus
the Studio FX bridge) with exactly one input changed. The only maths here is
choosing which input values to try.

DRIVERS (tornado chart)
    Each of the seven inputs is moved down and up by ``step_percent`` of its
    own value, others held fixed, and net profit is recomputed. ``swing`` is
    ``|profit(high) - profit(low)|``; drivers are ranked by swing (ties keep
    the fixed input order). A fee pushed past 100% is capped at 100 and the
    driver is flagged ``capped``. An input of 0 cannot move by a percentage,
    so its swing is 0.

FX CURVE
    Net profit at evenly spaced exchange rates around the scenario's rate
    (70% to 130% of it, widened to include the break-even rate when that lies
    between 35% and 200% of it), plus the exact current and break-even rates,
    so the curve passes through both. Engine-computed point by point.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, replace
from typing import Literal

from .currencies import ExchangeRateQuote
from .service import DEFAULT_QUOTE, INPUT_FIELDS, ScenarioInputs, ScenarioResult, analyse_inputs

__all__ = [
    "DEFAULT_STEP_PERCENT",
    "DriverImpact",
    "FX_CURVE_POINTS",
    "FxPoint",
    "Sensitivity",
    "analyse_sensitivity",
]

DEFAULT_STEP_PERCENT = 10.0
FX_CURVE_POINTS = 25  # evenly spaced points, before adding the current and break-even rates

_PERCENT_FIELDS = frozenset({"platform_fee_percent", "payment_fee_percent"})
_FX_LOW, _FX_HIGH = 0.70, 1.30  # default curve range, relative to the current rate
_FX_INCLUDE_MIN, _FX_INCLUDE_MAX = 0.35, 2.0  # widen to include r* only inside this band
_FX_MARGIN = 0.10  # space kept beyond r* when widening

Status = Literal["PROFITABLE", "BREAK_EVEN", "LOSS"]
_Run = Callable[[ScenarioInputs], ScenarioResult]  # one engine run, in the analysis' quote


@dataclass(frozen=True)
class DriverImpact:
    field: str
    low_value: float
    high_value: float
    low_net_profit: float
    high_net_profit: float
    swing: float
    capped: bool  # high value capped at 100% (fees only)


@dataclass(frozen=True)
class FxPoint:
    rate: float
    net_profit: float
    margin_percent: float
    status: Status


@dataclass(frozen=True)
class Sensitivity:
    baseline: ScenarioResult
    step_percent: float
    drivers: tuple[DriverImpact, ...]  # largest swing first
    fx_curve: tuple[FxPoint, ...]  # ascending rate
    quote: ExchangeRateQuote = DEFAULT_QUOTE  # how every rate above is written


def analyse_sensitivity(
    inputs: ScenarioInputs,
    *,
    step_percent: float = DEFAULT_STEP_PERCENT,
    quote: ExchangeRateQuote = DEFAULT_QUOTE,
) -> Sensitivity:
    """Sensitivity of one fully specified scenario (effective inputs, after overrides).

    Exchange rates (driver steps and the curve) are moved in ``quote`` terms.

    :raises ValueError: ``step_percent`` outside (0, 100).
    :raises service/engine errors: as :func:`service.analyse_inputs`.
    """
    if not 0 < step_percent < 100:
        raise ValueError(f"step_percent must be between 0 and 100 (received {step_percent!r})")

    def run(changed: ScenarioInputs) -> ScenarioResult:
        return analyse_inputs(changed, quote=quote)

    baseline = run(inputs)
    drivers = tuple(
        sorted(
            (_driver(inputs, name, step_percent / 100, run) for name in INPUT_FIELDS),
            key=lambda driver: -driver.swing,  # sorted() is stable: ties keep field order
        )
    )
    return Sensitivity(
        baseline=baseline,
        step_percent=step_percent,
        drivers=drivers,
        fx_curve=_fx_curve(inputs, baseline, run),
        quote=quote,
    )


def _driver(inputs: ScenarioInputs, name: str, step: float, run: _Run) -> DriverImpact:
    value = getattr(inputs, name)
    low = value * (1 - step)
    high = value * (1 + step)
    capped = False
    if name in _PERCENT_FIELDS and high > 100:
        high, capped = 100.0, True

    low_profit = run(replace(inputs, **{name: low})).net_profit
    high_profit = run(replace(inputs, **{name: high})).net_profit
    return DriverImpact(
        field=name,
        low_value=low,
        high_value=high,
        low_net_profit=low_profit,
        high_net_profit=high_profit,
        swing=abs(high_profit - low_profit),
        capped=capped,
    )


def _fx_curve(inputs: ScenarioInputs, baseline: ScenarioResult, run: _Run) -> tuple[FxPoint, ...]:
    rate = inputs.exchange_rate
    low, high = rate * _FX_LOW, rate * _FX_HIGH

    special = [rate]
    fx = baseline.break_even_fx
    if fx.kind == "rate" and fx.rate is not None:
        if rate * _FX_INCLUDE_MIN <= fx.rate <= rate * _FX_INCLUDE_MAX:
            low = min(low, fx.rate * (1 - _FX_MARGIN))
            high = max(high, fx.rate * (1 + _FX_MARGIN))
            special.append(fx.rate)

    step = (high - low) / (FX_CURVE_POINTS - 1)
    rates = {low + index * step for index in range(FX_CURVE_POINTS)}
    rates.update(special)

    points = []
    for point_rate in sorted(rates):
        result = run(replace(inputs, exchange_rate=point_rate))
        points.append(
            FxPoint(
                rate=point_rate,
                net_profit=result.net_profit,
                margin_percent=result.profit_margin_percent,
                status=result.status,
            )
        )
    return tuple(points)
