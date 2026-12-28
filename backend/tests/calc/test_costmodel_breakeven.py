"""Break-even price and rate with the new costs (docs/COST-MODEL.md section 10).

The generated cases use every new cost: tax in the price, both tax
accounting modes, both fee bases, duty under DAP and DDP, insurance,
brokerage, packaging, order fees over several units, advertising, an FX fee
or an all-in rate, a non-GBP home currency in scope B, and returns with
partial refunds. For each, expected profit at the unrounded break-even price
must be zero, and the rounded-up price must not lose money.
"""

from __future__ import annotations

import random
from dataclasses import replace
from decimal import Decimal as D
from decimal import localcontext

import pytest

from finance.calc.costlines.vocab import Payer
from finance.calc.costmodel import (
    Amount,
    BreakEvenPriceKind,
    BreakEvenRateKind,
    CostCurrency,
    CostModelInputs,
    ExchangeRate,
    FeeBase,
    Lane,
    Quote,
    ResultStatus,
    Returns,
    TaxAccountedBy,
    evaluate,
    expected_profit_at,
)
from finance.calc.money import make_context

CASES = 1200
SEED = 4096
ZERO_TOL = D("1e-40")


def _money(rng: random.Random, high: int) -> D:
    return D(rng.randint(0, high * 100)) / 100


def _rate(rng: random.Random, high_percent: int) -> D:
    return D(rng.randint(0, high_percent * 100)) / 10_000


def _generate(rng: random.Random) -> CostModelInputs:
    lane = rng.choice((Lane.IN_US, Lane.GB_GB))
    home = "INR" if lane is Lane.IN_US else rng.choice(("GBP", "GBP", "INR", "EUR"))
    selling = "USD" if lane is Lane.IN_US else "GBP"
    converting = home != selling
    fx = None
    fx_fee = D(0)
    if converting:
        all_in = rng.random() < 0.3
        fx = ExchangeRate(
            D(rng.randint(5_000, 2_000_000)) / 10_000,
            rng.choice(tuple(Quote)),
            includes_provider_margin=all_in,
        )
        fx_fee = D(0) if all_in else _rate(rng, 5)

    def amount(high: int, may_be_home: bool = True, units: bool = False) -> Amount:
        currency = (
            CostCurrency.HOME
            if may_be_home and lane is Lane.IN_US and rng.random() < 0.5
            else CostCurrency.SELLING
        )
        scale = 80 if currency is CostCurrency.HOME else 1
        return Amount(_money(rng, high * scale), currency, rng.randint(1, 6) if units else 1)

    product = amount(60)
    with localcontext(make_context()):
        if product.currency is CostCurrency.HOME:
            q = fx.quote
            product_selling = product.value / fx.rate if q is Quote.SOURCE_PER_TARGET else product.value * fx.rate
        else:
            product_selling = product.value
    recovered = (product_selling * D(rng.randint(0, 100)) / 100).quantize(D("0.01"), rounding="ROUND_DOWN")

    customs = None
    duty = D(0)
    insurance_rate = D(0)
    payer = Payer.SELLER
    if lane is Lane.IN_US:
        payer = rng.choice((Payer.SELLER, Payer.BUYER))
        if rng.random() < 0.7:
            customs = _money(rng, 200)
            duty = _rate(rng, 30)
            insurance_rate = _rate(rng, 2)

    return CostModelInputs(
        lane=lane,
        price=D(rng.randint(1, 40_000)) / 100,
        product_cost=product,
        home_currency=home,
        price_tax_rate=D(0) if lane is Lane.IN_US else rng.choice((D("0.20"), D("0.05"), D(0))),
        tax_accounted_by=rng.choice(tuple(TaxAccountedBy)),
        fee_base=rng.choice(tuple(FeeBase)),
        # One case in ten has fees high enough that no price may break even.
        marketplace_fee_rate=_rate(rng, 40) if rng.random() < 0.9 else _rate(rng, 120),
        payment_fee_rate=_rate(rng, 6),
        order_fee=Amount(_money(rng, 5), units=rng.randint(1, 6)),
        freight=amount(20, units=True),
        packaging=amount(3, units=True),
        other_costs=amount(5),
        fulfilment=Amount(_money(rng, 10)),
        insurance=Amount(_money(rng, 2)),
        insurance_rate=insurance_rate,
        brokerage=Amount(_money(rng, 30), units=rng.randint(1, 50)) if lane is Lane.IN_US else Amount(),
        customs_value=customs,
        duty_rate=duty,
        duty_payer=payer,
        advertising=Amount(_money(rng, 4)),
        advertising_rate=_rate(rng, 15),
        fx=fx,
        fx_fee_rate=fx_fee,
        returns=Returns(
            rate=_rate(rng, 40) if rng.random() < 0.8 else D(0),
            refund_share=rng.choice((D(1), D(1), D("0.5"), D(0))),
            fee_refund_share=rng.choice((D(1), D("0.8"), D(0))),
            return_shipping=_money(rng, 10),
            recovered_value=recovered,
        ),
    )


_CASES = [_generate(random.Random(SEED + n)) for n in range(CASES)]


@pytest.mark.parametrize("case", range(CASES))
def test_profit_is_zero_at_the_break_even_price(case):
    inputs = _CASES[case]
    result = evaluate(inputs)
    be = result.break_even_price
    if be.kind is BreakEvenPriceKind.IMPOSSIBLE:
        # No price breaks even: profit stays below zero at every price tried.
        for exponent in range(-2, 10):
            assert expected_profit_at(inputs, D(10) ** exponent) < 0
        return

    x = be.unrounded
    scale = max(D(1), x, abs(result.expected_profit))
    if x > 0:
        assert abs(expected_profit_at(inputs, x)) <= ZERO_TOL * scale
        # It is the lowest such price: a little below it, profit is negative.
        below = x - max(x * D("1e-9"), D("1e-12"))
        assert expected_profit_at(inputs, below) < 0
    else:
        assert expected_profit_at(inputs, D(0)) >= 0
    # The price shown is the next cent up and never loses money.
    assert be.price >= x
    assert be.price - x < D("0.01")
    assert expected_profit_at(inputs, be.price) >= 0
    assert be.exact == x.quantize(D("1e-10"))


@pytest.mark.parametrize("case", range(0, CASES, 4))
def test_profit_is_zero_at_the_break_even_rate(case):
    inputs = _CASES[case]
    result = evaluate(inputs)
    ber = result.break_even_rate
    if ber.kind is not BreakEvenRateKind.RATE:
        return
    from dataclasses import replace

    moved = replace(inputs, fx=replace(inputs.fx, rate=ber.rate))
    try:
        profit = expected_profit_at(moved, inputs.price)
    except ValueError:
        # Moving the rate can make the recovered value exceed the converted
        # product cost; the check does not apply to that case.
        return
    assert abs(profit) <= ZERO_TOL * max(D(1), inputs.price)


def test_generated_cases_reach_every_kind_and_piece():
    from dataclasses import replace

    assert len(_CASES) >= 1000
    results = [evaluate(c) for c in _CASES]
    assert {r.break_even_price.kind for r in results} == set(BreakEvenPriceKind)
    assert {r.break_even_rate.kind for r in results} == set(BreakEvenRateKind)
    # The piecewise solver is exercised: many break-evens lie beyond the price
    # where the returned payout turns positive. (Break-evens where the kept
    # payout is negative are rare in generated data; a fixed case covers them.)
    returned_positive = 0
    for inputs, result in zip(_CASES, results):
        be = result.break_even_price
        if be.kind is not BreakEvenPriceKind.PRICE or be.unrounded == 0 or inputs.fx_fee_rate == 0:
            continue
        at_be = evaluate(replace(inputs, price=be.price))
        has_flat_fee = inputs.order_fee.value > 0 or inputs.payment_order_fee.value > 0
        if has_flat_fee and at_be.returned_payout > 0:
            returned_positive += 1
    assert returned_positive >= 20, returned_positive


# ------------------------------------------------------------ fixed cases
def _uk(**changes) -> CostModelInputs:
    base = dict(
        lane=Lane.GB_GB,
        price=D("120"),
        price_tax_rate=D("0.20"),
        product_cost=Amount(D("40")),
        marketplace_fee_rate=D("0.10"),
    )
    base.update(changes)
    return CostModelInputs(**base)


def test_no_break_even_when_fees_take_everything():
    result = evaluate(_uk(marketplace_fee_rate=D("0.70"), payment_fee_rate=D("0.30"),
                          price_tax_rate=D(0)))
    assert result.break_even_price.kind is BreakEvenPriceKind.IMPOSSIBLE
    assert result.break_even_price.price is None


def test_no_break_even_when_every_order_is_returned_and_refunded():
    result = evaluate(_uk(returns=Returns(rate=D(1))))
    assert result.break_even_price.kind is BreakEvenPriceKind.IMPOSSIBLE


def test_no_break_even_with_no_costs_and_fees_above_100_percent():
    """Profit is zero at price 0 but falls with any price above it."""
    result = evaluate(_uk(product_cost=Amount(), marketplace_fee_rate=D("1.10"), price_tax_rate=D(0)))
    assert result.break_even_price.kind is BreakEvenPriceKind.IMPOSSIBLE


def test_zero_costs_break_even_at_zero():
    result = evaluate(_uk(product_cost=Amount(), marketplace_fee_rate=D(0)))
    assert result.break_even_price.price == D("0.00")
    assert result.break_even_price.exact == D("0E-10")


def test_break_even_rate_unreachable_when_selling_costs_alone_lose():
    result = evaluate(CostModelInputs(
        lane=Lane.IN_US, price=D("10"), product_cost=Amount(D("100"), CostCurrency.HOME),
        freight=Amount(D("20")), fx=ExchangeRate(D("84")),
    ))
    assert result.break_even_rate.kind is BreakEvenRateKind.UNREACHABLE


@pytest.mark.parametrize("quote", list(Quote))
@pytest.mark.parametrize("rate", ["84", "83.5", "92.83", "84.12345"])
def test_rate_unreachable_when_the_other_terms_cancel_out(rate, quote):
    """15 less a 4% fee and 14.40 freight is exactly 0: the product cost can
    never be covered. Decimal residue in that 0 must not be divided by."""
    given = D(rate) if quote is Quote.SOURCE_PER_TARGET else round(1 / D(rate), 16)
    result = evaluate(CostModelInputs(
        lane=Lane.IN_US, price=D("15"), product_cost=Amount(D("200"), CostCurrency.HOME),
        freight=Amount(D("14.40")), marketplace_fee_rate=D("0.04"), fx=ExchangeRate(given, quote),
    ))
    assert result.break_even_rate.kind is BreakEvenRateKind.UNREACHABLE
    assert result.break_even_rate.rate is None and result.break_even_rate.cushion_percent is None
    assert result.status is ResultStatus.LOSS


def test_the_smallest_real_margin_still_has_a_break_even_rate():
    """0.000001 is the smallest amount that can be typed, and far above the residue."""
    result = evaluate(CostModelInputs(
        lane=Lane.IN_US, price=D("15"), product_cost=Amount(D("200"), CostCurrency.HOME),
        freight=Amount(D("14.399999")), marketplace_fee_rate=D("0.04"), fx=ExchangeRate(D("84")),
    ))
    assert result.break_even_rate.kind is BreakEvenRateKind.RATE
    assert result.break_even_rate.display == D("200000000.0000")


def test_break_even_across_a_payout_sign_change():
    """A large order fee makes the returned payout change sign within the
    price range; the solver must use the right piece."""
    inputs = CostModelInputs(
        lane=Lane.GB_GB, price=D("50"), price_tax_rate=D("0.20"), home_currency="INR",
        product_cost=Amount(D("10")), order_fee=Amount(D("30")),
        marketplace_fee_rate=D("0.10"), fx=ExchangeRate(D("110")), fx_fee_rate=D("0.05"),
        returns=Returns(rate=D("0.3"), refund_share=D("0.5"), fee_refund_share=D(0)),
    )
    be = evaluate(inputs).break_even_price
    assert be.kind is BreakEvenPriceKind.PRICE
    assert abs(expected_profit_at(inputs, be.unrounded)) <= ZERO_TOL * be.unrounded


def test_break_even_where_the_kept_payout_is_negative():
    """Kept orders pay out less than the order fee at the break-even price, so
    the kept FX fee is zero there, while returned orders (no refund, fees
    returned) still pay out and carry the FX fee."""
    inputs = CostModelInputs(
        lane=Lane.GB_GB, price=D("50"), price_tax_rate=D("0.20"), home_currency="INR",
        tax_accounted_by=TaxAccountedBy.MARKETPLACE, product_cost=Amount(D("5")),
        order_fee=Amount(D("80")), marketplace_fee_rate=D("0.10"),
        fx=ExchangeRate(D("110")), fx_fee_rate=D("0.05"),
        returns=Returns(rate=D("0.5"), refund_share=D(0)),
    )
    be = evaluate(inputs).break_even_price
    at_be = evaluate(replace(inputs, price=be.price))
    assert be.price == D("108.86")
    assert at_be.payout < 0 < at_be.returned_payout
    assert at_be.fx_fee == 0
    assert abs(expected_profit_at(inputs, be.unrounded)) <= ZERO_TOL * be.unrounded
    assert expected_profit_at(inputs, be.price) >= 0


@pytest.mark.parametrize("cost", ["40.05", "12.35", "0.05", "999.95", "7.10"])
def test_whole_cent_break_even_is_not_pushed_up_a_cent(cost):
    """x* = 1.2 x cost is a whole number of cents, but 1/1.2 does not
    terminate, so x* carries division noise. Dropping the noise keeps the
    shown price at x*, not one cent above it."""
    inputs = CostModelInputs(
        lane=Lane.GB_GB, price=D("100"), price_tax_rate=D("0.20"), product_cost=Amount(D(cost)),
    )
    be = evaluate(inputs).break_even_price
    assert be.price == D(cost) * D("1.2")


def test_shown_price_guard_adds_a_cent_when_needed():
    """Validated inputs cannot reach the guard, so it is checked directly."""
    from finance.calc.costmodel.breakeven import solve_price

    target = D("5.000000000000000000000000000000000001")
    with localcontext(make_context()):
        be = solve_price(lambda x: x - target, ())
    assert be.unrounded == target
    assert be.price == D("5.01")


# ------------------------------------------------- independent closed form
def _closed_form(inputs: CostModelInputs):
    """Section 10.1 written out from the spec, independent of the evaluator:
    returns E(x) and the candidate break-even prices of every FX-fee piece."""
    from finance.calc.costmodel import Quote as Q

    def conv(amount: Amount) -> D:
        value = amount.value
        if amount.currency is CostCurrency.HOME:
            rate = inputs.fx.rate
            value = value / rate if inputs.fx.quote is Q.SOURCE_PER_TARGET else value * rate
        return value / amount.units

    g = 1 / (1 + inputs.price_tax_rate)
    f = inputs.marketplace_fee_rate + inputs.payment_fee_rate
    k = D(1) if inputs.fee_base is FeeBase.PRICE_WITH_TAX else g
    home = inputs.home_currency or ("INR" if inputs.lane is Lane.IN_US else "GBP")
    selling = "USD" if inputs.lane is Lane.IN_US else "GBP"
    all_in = inputs.fx is not None and inputs.fx.includes_provider_margin
    phi = inputs.fx_fee_rate if home != selling and not all_in else D(0)
    q = g if inputs.tax_accounted_by is TaxAccountedBy.MARKETPLACE else D(1)
    p = q - f * k
    flat = conv(inputs.order_fee) + conv(inputs.payment_order_fee)
    customs = inputs.customs_value or D(0)
    duty = inputs.duty_rate * customs if inputs.duty_payer is Payer.SELLER else D(0)
    insurance = conv(inputs.insurance) + inputs.insurance_rate * customs
    outbound = (conv(inputs.freight) + conv(inputs.packaging) + conv(inputs.other_costs)
                + conv(inputs.fulfilment) + insurance + conv(inputs.brokerage) + duty
                + conv(inputs.advertising))
    product = conv(inputs.product_cost)
    r = inputs.returns
    rho = r.rate
    p_r = (1 - r.refund_share) * q - (1 - r.fee_refund_share) * f * k
    adv = inputs.advertising_rate * g

    def coefficients(phi_k, phi_r):
        a = g - f * k - phi_k * p - adv
        big_f = product + outbound + flat * (1 - phi_k)
        a_r = (1 - r.refund_share) * g - (1 - r.fee_refund_share) * f * k - phi_r * p_r - adv
        c_r = flat * (1 - phi_r) + outbound + product - r.recovered_value + r.return_shipping
        return (1 - rho) * a + rho * a_r, (1 - rho) * big_f + rho * c_r

    def phis(x):
        return (phi if p * x - flat > 0 else D(0), phi if p_r * x - flat > 0 else D(0))

    def expected(x):
        big_a, big_b = coefficients(*phis(x))
        return big_a * x - big_b

    def consistent(x, phi_k, phi_r):
        for coefficient, fee in ((p, phi_k), (p_r, phi_r)):
            payout = coefficient * x - flat
            if abs(payout) > D("1e-40") and (fee == phi) != (payout > 0) and phi != 0:
                return False
        return True

    candidates = set()
    for phi_k in {phi, D(0)}:
        for phi_r in {phi, D(0)}:
            big_a, big_b = coefficients(phi_k, phi_r)
            if big_a > 0:
                x = big_b / big_a
                if x > 0 and consistent(x, phi_k, phi_r):
                    candidates.add(x)
    return expected, candidates


@pytest.mark.parametrize("case", range(CASES))
def test_evaluator_matches_the_closed_form(case):
    inputs = _CASES[case]
    result = evaluate(inputs)
    with localcontext(make_context()):
        expected, candidates = _closed_form(inputs)
        assert abs(expected(inputs.price) - result.expected_profit) <= ZERO_TOL * max(
            D(1), inputs.price
        )
        be = result.break_even_price
        if be.kind is BreakEvenPriceKind.IMPOSSIBLE:
            assert candidates == set()
        elif be.unrounded > 0:
            lowest = min(candidates)
            assert abs(lowest - be.unrounded) <= D("1e-30") * lowest
