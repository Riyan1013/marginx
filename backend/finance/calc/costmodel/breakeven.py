"""Break-even price and break-even exchange rate (docs/COST-MODEL.md section 10).

Break-even price. Expected profit ``E(x)`` is continuous and linear between
the prices where the payout of a kept or of a returned order changes sign
(the FX fee is charged only on a positive payout). The solver takes those
prices, evaluates ``E`` with the evaluator itself at the ends of each piece,
and solves the first piece where ``E`` reaches zero. There is no second copy
of the cost rules here.

The price shown is ``x*`` rounded up to the next cent (decision O-1). Values
below 1e-30 are first dropped from ``x*``: they are division noise at
precision 60, and keeping them could push an exact whole-cent ``x*`` up by a
cent.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Callable, Iterable

from ..money import round_amount, round_ratio, round_up_to_increment
from .result import BreakEvenPrice, BreakEvenRate
from .vocab import STATUS_ZERO_TOLERANCE, BreakEvenPriceKind, BreakEvenRateKind, Quote

ZERO = Decimal(0)
ONE = Decimal(1)
CENT = Decimal("0.01")
NOISE = Decimal("1e-30")
#: Slopes this small, relative to the values they come from, are rounding at
#: precision 60 and mean zero. Fees of exactly 100% give one: without this, the
#: "root" is a price around 1e57 instead of "no price breaks even".
SLOPE_NOISE = Decimal("1e-55")


def _slope(at_low: Decimal, at_high: Decimal, width: Decimal) -> Decimal:
    slope = (at_high - at_low) / width
    return ZERO if abs(slope) <= SLOPE_NOISE * max(ONE, abs(at_low)) else slope


def linear_root(value_at: Callable[[Decimal], Decimal]) -> Decimal | None:
    """The positive root of a linear function of price, if it has one."""
    at_zero = value_at(ZERO)
    slope = _slope(at_zero, value_at(ONE), ONE)
    if slope == 0:
        return None
    root = -at_zero / slope
    return root if root > 0 else None


def solve_price(
    expected_at: Callable[[Decimal], Decimal], breakpoints: Iterable[Decimal | None]
) -> BreakEvenPrice:
    """The lowest price from which expected profit is zero or more.

    Each piece is ``[low, high]``, the last one open-ended. A piece that
    starts at zero or more and does not fall gives its start (only possible
    at price 0, when there are no fixed costs and fees leave a margin). A
    piece that starts below zero and ends at zero or more gives its root.
    """
    points = sorted({ZERO} | {b for b in breakpoints if b is not None and b > 0})
    for index, low in enumerate(points):
        at_low = expected_at(low)
        last = index + 1 == len(points)
        high = low + ONE if last else points[index + 1]
        at_high = expected_at(high)
        slope = _slope(at_low, at_high, high - low)
        if at_low >= 0 and slope >= 0:
            return _price(low, expected_at)
        if at_low < 0 and slope > 0 and (last or at_high >= 0):
            return _price(low + (-at_low) / slope, expected_at)
    return BreakEvenPrice(kind=BreakEvenPriceKind.IMPOSSIBLE)


def _price(x: Decimal, expected_at: Callable[[Decimal], Decimal]) -> BreakEvenPrice:
    # Validated inputs keep x* far below 1e25, so quantize fits in 60 digits.
    cleaned = x.quantize(NOISE) if x.adjusted() < 25 else x
    shown = round_up_to_increment(cleaned, CENT)
    # Guard: dropping the noise must never show a loss-making price.
    if expected_at(shown) < 0:
        shown += CENT
    return BreakEvenPrice(
        kind=BreakEvenPriceKind.PRICE,
        price=shown,
        exact=round_ratio(x),
        unrounded=x,
    )


def solve_rate(
    expected_profit: Decimal, home_costs: Decimal, rate: Decimal | None, quote: Quote | None
) -> BreakEvenRate:
    """Break-even exchange rate (section 10.2).

    ``home_costs`` is ``S``, the expected home-currency costs per unit, in the
    home currency. ``D`` is every term that does not depend on the rate. When
    those terms cancel out, what is left is zero or calculation residue
    (STATUS_ZERO_TOLERANCE), and no rate can cover the home costs. Dividing by
    the residue would give a rate around 1e58.
    """
    if home_costs == 0 or rate is None or quote is None:
        return BreakEvenRate(kind=BreakEvenRateKind.NOT_APPLICABLE)
    if quote is Quote.SOURCE_PER_TARGET:
        rest = expected_profit + home_costs / rate
    else:
        rest = expected_profit + home_costs * rate
    if rest <= STATUS_ZERO_TOLERANCE:
        return BreakEvenRate(kind=BreakEvenRateKind.UNREACHABLE)
    if quote is Quote.SOURCE_PER_TARGET:
        r_star = home_costs / rest
        adverse = rate - r_star
    else:
        r_star = rest / home_costs
        adverse = r_star - rate
    cushion = adverse / rate * 100
    return BreakEvenRate(
        kind=BreakEvenRateKind.RATE,
        rate=r_star,
        display=round_amount(r_star, 4),
        exact=round_ratio(r_star),
        cushion_percent=cushion,
        cushion_display=round_amount(cushion, 2),
    )
