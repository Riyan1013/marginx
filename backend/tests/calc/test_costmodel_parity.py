"""CA-2 parity under amendment CM-1 (docs/COST-MODEL.md section 15.2).

With no new costs, cost model 2.0 must give today's results. This is the
only cost model test that imports the legacy path: the protected engine
through the Studio service, which calls it unchanged and adds the currency
conversion and the break-even exchange rate.

The legacy path is float64 and 2.0 is Decimal, so values are compared at a
relative tolerance of 1e-12. The absolute floor is 1e-12 times the largest
magnitude in the calculation (price or total costs), because a profit near
zero is the difference of two much larger floats. Where the two disagree on
whether a break-even exists, the input must sit exactly on the boundary.
"""

from __future__ import annotations

import random
from decimal import Decimal as D

import pytest

from finance.calc.costmodel import (
    Amount,
    BreakEvenPriceKind,
    BreakEvenRateKind,
    CostCurrency,
    CostModelInputs,
    ExchangeRate,
    Lane,
    Quote,
    evaluate,
)
from finance.studio.service import ScenarioInputs, analyse_inputs

CASES = 1200
SEED = 20261223
TOL = D("1e-12")


def _money(rng: random.Random, high: int) -> D:
    return D(rng.randint(0, high * 100)) / 100


def _generate(rng: random.Random):
    price = D(rng.randint(1, 50_000)) / 100  # 0.01 to 500.00
    product = _money(rng, rng.choice((0, 100, 5_000, 20_000)))
    other = _money(rng, rng.choice((0, 50, 1_000)))
    shipping = _money(rng, rng.choice((0, 5, 50)))
    if rng.random() < 0.1:
        # Combined fees at or above 100%: no break-even price.
        platform = D(rng.randint(5_000, 9_000)) / 100
        payment = D(100) - platform + D(rng.randint(0, 2_000)) / 100
    else:
        platform = D(rng.randint(0, 6_000)) / 100
        payment = D(rng.randint(0, 3_500)) / 100
    rate = D(rng.randint(5_000, 2_000_000)) / 10_000  # 0.5 to 200
    quote = rng.choice((Quote.SOURCE_PER_TARGET, Quote.TARGET_PER_SOURCE))
    return price, product, other, shipping, platform, payment, rate, quote


def _cases():
    rng = random.Random(SEED)
    return [_generate(rng) for _ in range(CASES)]


def _close(new: D, old: float, scale: D, factor: D = D(1)) -> bool:
    old_d = D(old)
    bound = TOL * factor * max(abs(old_d), scale)
    return abs(new - old_d) <= bound


@pytest.mark.parametrize("case", range(CASES))
def test_matches_the_legacy_engine(case):
    price, product, other, shipping, platform, payment, rate, quote = _CASES[case]

    legacy = analyse_inputs(
        ScenarioInputs(
            product_cost=float(product),
            other_fixed_costs=float(other),
            shipping_cost=float(shipping),
            selling_price=float(price),
            platform_fee_percent=float(platform),
            payment_fee_percent=float(payment),
            exchange_rate=float(rate),
        ),
        quote=quote.value,
    )
    new = evaluate(
        CostModelInputs(
            lane=Lane.IN_US,
            price=price,
            product_cost=Amount(product, CostCurrency.HOME),
            other_costs=Amount(other, CostCurrency.HOME),
            freight=Amount(shipping),
            marketplace_fee_rate=platform / 100,
            payment_fee_rate=payment / 100,
            fx=ExchangeRate(rate, quote),
        )
    )

    total_new = new.price - new.expected_profit
    scale = max(price, total_new)

    # Lines.
    legacy_lines = {line.key: line.amount for line in legacy.cost_breakdown}
    pairs = {
        "productCost": "product_cost",
        "otherFixedCosts": "other",
        "shipping": "freight",
        "platformFee": "marketplace_fee",
        "paymentFee": "payment_fee",
    }
    for old_key, new_key in pairs.items():
        try:
            amount = new.line(new_key).amount
        except KeyError:
            amount = D(0)  # zero lines are not listed
        assert _close(amount, legacy_lines[old_key], scale), old_key

    # Totals, profit and margin.
    assert _close(total_new, legacy.total_costs, scale)
    assert _close(new.expected_profit, legacy.net_profit, scale)
    assert _close(new.margin_percent, legacy.profit_margin_percent, scale * 100 / price)
    assert new.expected_profit == new.profit_if_kept  # no returns

    # Break-even price.
    if legacy.break_even_price.possible:
        assert new.break_even_price.kind is BreakEvenPriceKind.PRICE
        exact = new.break_even_price.unrounded
        assert _close(exact, legacy.break_even_price.price, exact)
    else:
        fee_room = 1 - (platform + payment) / 100
        if new.break_even_price.kind is not BreakEvenPriceKind.IMPOSSIBLE:
            assert abs(fee_room) <= TOL, "break-even kinds differ away from the boundary"

    # Break-even exchange rate.
    old_fx = legacy.break_even_fx
    new_fx = new.break_even_rate
    rest = price * (1 - (platform + payment) / 100) - shipping  # D in section 10.2
    if old_fx.kind == "rate" and new_fx.kind is BreakEvenRateKind.RATE:
        # r* = S / D: its error grows as D shrinks against the price.
        factor = max(D(1), (price + shipping) / abs(rest))
        assert _close(new_fx.rate, old_fx.rate, abs(new_fx.rate), factor)
        assert _close(
            new_fx.cushion_percent,
            old_fx.cushion_percent,
            abs(new_fx.cushion_percent) + 100,
            factor * max(D(1), abs(new_fx.rate) / rate),
        )
    elif old_fx.kind != new_fx.kind.value:
        assert abs(rest) <= TOL * (price + shipping), (old_fx.kind, new_fx.kind)


_CASES = _cases()


def test_generated_cases_cover_every_kind():
    kinds_price, kinds_rate = set(), set()
    for price, product, other, shipping, platform, payment, rate, quote in _CASES:
        result = evaluate(
            CostModelInputs(
                lane=Lane.IN_US,
                price=price,
                product_cost=Amount(product, CostCurrency.HOME),
                other_costs=Amount(other, CostCurrency.HOME),
                freight=Amount(shipping),
                marketplace_fee_rate=platform / 100,
                payment_fee_rate=payment / 100,
                fx=ExchangeRate(rate, quote),
            )
        )
        kinds_price.add(result.break_even_price.kind)
        kinds_rate.add(result.break_even_rate.kind)
    assert kinds_price == set(BreakEvenPriceKind)
    assert kinds_rate == set(BreakEvenRateKind)
    assert len(_CASES) >= 1000
