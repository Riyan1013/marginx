"""The ten worked examples of docs/COST-MODEL.md section 14, exactly."""

from __future__ import annotations

from decimal import Decimal as D, localcontext

import pytest

from costmodel_cases import EX1, EX4, EX5, EX6, EX8, EX9, EX10, EX3, EX2, EX7, EXAMPLES
from finance.calc.money import make_context
from finance.calc.costmodel import (
    CALCULATION_VERSION,
    BreakEvenPriceKind,
    BreakEvenRateKind,
    ResultStatus,
    evaluate,
)


@pytest.mark.parametrize("name", list(EXAMPLES))
def test_example_matches_the_spec(name):
    inputs, want = EXAMPLES[name]
    result = evaluate(inputs)
    shown = result.display

    assert shown.expected_profit == want.profit
    assert shown.margin_percent == want.margin
    assert shown.margin_with_tax_percent == want.margin_with_tax
    assert shown.payout == want.payout
    assert result.break_even_price.kind is BreakEvenPriceKind.PRICE
    assert result.break_even_price.price == want.break_even
    assert result.break_even_price.exact == want.break_even_exact
    assert shown.home_profit == want.home_profit
    assert result.calculation_version == CALCULATION_VERSION == "cost-model-2.0"
    if want.break_even_rate is None:
        assert result.break_even_rate.kind is BreakEvenRateKind.NOT_APPLICABLE
    else:
        assert result.break_even_rate.kind is BreakEvenRateKind.RATE
        assert result.break_even_rate.display == want.break_even_rate
        assert result.break_even_rate.cushion_display == want.cushion
    # Every example's displayed lines add up, so no rounding note.
    assert result.rounded_for_display is False


def test_example_1_lines_step_by_step():
    r = evaluate(EX1)
    assert r.line("product_cost").amount == D("20")
    assert r.line("freight").amount == D("8")
    assert r.line("marketplace_fee").amount == D("12")
    assert r.payout == D("88")
    assert r.fx_fee == D("1.76")
    assert r.expected_profit == D("58.24")  # exact, unrounded
    assert r.sales_tax == 0
    assert r.status is ResultStatus.PROFITABLE


def test_example_2_duty_is_a_fixed_seller_cost():
    r = evaluate(EX2)
    duty = r.line("customs_duty")
    assert duty.amount == D("8") and duty.counted
    assert r.expected_profit == D("50.24")
    # The 2dp value the product owner checked is the exact x* to two decimals.
    assert r.break_even_price.exact.quantize(D("0.01")) == D("41.74")


def test_example_3_vat_removed_once():
    r = evaluate(EX3)
    assert r.price_without_tax == D("100")
    assert r.sales_tax == D("20")
    assert r.line("sales_tax").counted is False
    assert r.expected_profit == D("40")
    assert r.break_even_price.exact.quantize(D("0.01")) == D("65.45")


def test_example_4_returns_line():
    r = evaluate(EX4)
    assert r.profit_if_kept == D("40")
    assert r.returned_result == D("-36")
    assert r.returns_line == D("3.80")
    assert r.expected_profit == D("36.20")
    assert r.line("returns").counted


def test_example_5_unrounded_values():
    r = evaluate(EX5)
    with localcontext(make_context()):
        expected = D("36") - D("1400") / D("84") - D("100") / D("84") - D("6") - D("4.32") - D("1.044")
    assert abs(r.expected_profit - expected) < D("1e-50")
    assert r.display.price_without_tax - sum(
        line.display for line in r.lines if line.counted
    ) == D("6.78")


def test_example_6_is_a_loss_with_unrounded_margin():
    r = evaluate(EX6)
    assert r.expected_profit == D("-2.128")
    assert r.status is ResultStatus.LOSS
    assert r.display.margin_percent == D("-7.09")  # revision 1 gave -7.10
    assert r.break_even_rate.cushion_percent < 0


def test_example_7_order_fee_split_over_units():
    r = evaluate(EX7)
    assert r.line("order_fee").amount == D("0.5")
    assert r.expected_profit == D("39.50")


def test_example_8_home_profit_equals_example_1():
    all_in, mid = evaluate(EX8), evaluate(EX1)
    assert all_in.fx_fee == 0
    assert all_in.includes_provider_margin is True
    assert all_in.display.home_profit == mid.display.home_profit == D("4892.16")
    assert all_in.break_even_price.exact == mid.break_even_price.exact
    # The all-in break-even rate is the mid rate one times (1 - 0.02).
    with localcontext(make_context()):
        gap = all_in.break_even_rate.rate - mid.break_even_rate.rate * D("0.98")
    assert abs(gap) < D("1e-50")


def test_example_9_marketplace_vat_changes_only_the_payout():
    seller, marketplace = evaluate(EX3), evaluate(EX9)
    assert marketplace.expected_profit == seller.expected_profit
    assert seller.payout - marketplace.payout == D("20")


def test_example_10_fx_fee_on_converted_payout():
    r = evaluate(EX10)
    assert r.payout == D("88")
    assert r.fx_fee == D("1.76")
    assert r.expected_profit == D("38.24")
    assert r.home_currency == "INR"


def test_examples_carry_version_and_rate_fields():
    for inputs in (EX1, EX2, EX5, EX6, EX8, EX10):
        r = evaluate(inputs)
        assert r.rate_source == "typed"
        assert r.rate_entered_on is None  # none typed in the examples
    for inputs in (EX3, EX4, EX7, EX9):
        r = evaluate(inputs)
        assert r.rate_source is None  # no rate is used


# ----------------------------------------- unrounded values and line displays
# Unrounded values that do not terminate are compared to 50 decimal places:
# precision 60 leaves the last digits to the order of operations.
PLACES = D("1e-50")


def _same(a: D, b: D) -> bool:
    with localcontext(make_context()):
        return a.quantize(PLACES) == b.quantize(PLACES)


@pytest.mark.parametrize(
    "inputs,lines",
    [
        (EX5, {"product_cost": "16.67", "other": "1.19", "freight": "6.00",
               "marketplace_fee": "4.32", "payment_fee": "1.04"}),
        (EX6, {"product_cost": "20.00", "freight": "8.00", "marketplace_fee": "3.60",
               "fx_cost": "0.53"}),
        (EX8, {"product_cost": "20.41", "freight": "8.16", "marketplace_fee": "12.00"}),
        (EX4, {"product_cost": "40.00", "fulfilment": "8.00", "marketplace_fee": "12.00",
               "returns": "3.80", "sales_tax": "20.00"}),
        (EX10, {"fx_cost": "1.76", "sales_tax": "20.00"}),
    ],
)
def test_line_displays(inputs, lines):
    result = evaluate(inputs)
    for key, shown in lines.items():
        assert result.line(key).display == D(shown), key


def test_unrounded_values_of_the_examples():
    with localcontext(make_context()):
        ex5_profit = D("36") - D("1400") / D("84") - D("100") / D("84") - D("6") - D("5.364")
        ex8_profit = D("88") - D("2352") / D("82.32")
        ex6_margin = D("-2.128") / D("30") * 100
        rates = {
            "1": (EX1, D("2352") / D("86.24")),
            "2": (EX2, D("2352") / D("78.24")),
            "5": (EX5, D("1500") / D("24.636")),
            "6": (EX6, D("2352") / D("25.872")),
            "8": (EX8, D("2352") / D("88")),
        }
    assert _same(evaluate(EX5).expected_profit, ex5_profit)
    assert _same(evaluate(EX8).expected_profit, ex8_profit)
    assert _same(evaluate(EX6).margin_percent, ex6_margin)
    for name, (inputs, rate) in rates.items():
        result = evaluate(inputs).break_even_rate
        assert _same(result.rate, rate), name
        with localcontext(make_context()):
            assert result.exact == rate.quantize(D("1e-10")), name
