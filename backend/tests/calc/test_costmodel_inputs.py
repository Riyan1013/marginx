"""Inputs, payers, tax, warnings and the feature switch of cost model 2.0
(docs/COST-MODEL.md sections 3 to 8, 12 and 15)."""

from __future__ import annotations

import ast
import pathlib
from dataclasses import replace
from datetime import date
from decimal import Decimal as D

import pytest

from costmodel_cases import EX1, EX2, EX3, EX9, EX10
from finance.calc.costlines.vocab import Payer
from finance.calc.costmodel import (
    COST_MODEL_ENABLED,
    Amount,
    Code,
    CostCurrency,
    CostModelInputError,
    CostModelInputs,
    ExchangeRate,
    FeeBase,
    Lane,
    Returns,
    evaluate,
)
from finance.calc.costmodel.vocab import CATEGORIES, NOT_CREATED_IN_2_0

BACKEND = pathlib.Path(__file__).resolve().parents[2]


def _codes(inputs) -> frozenset[Code]:
    with pytest.raises(CostModelInputError) as caught:
        evaluate(inputs)
    return caught.value.codes


def _fields(inputs) -> set[str]:
    with pytest.raises(CostModelInputError) as caught:
        evaluate(inputs)
    return {p.field for p in caught.value.problems}


# ---------------------------------------------------------------- invalid input
@pytest.mark.parametrize(
    "changes,field",
    [
        ({"price": D(0)}, "price"),
        ({"price": D("-1")}, "price"),
        ({"price": 100.0}, "price"),  # floats are refused
        ({"price": D("NaN")}, "price"),
        ({"price": D("Infinity")}, "price"),
        ({"marketplace_fee_rate": D("-0.01")}, "marketplace_fee_rate"),
        ({"fx_fee_rate": D("1")}, "fx_fee_rate"),
        ({"product_cost": Amount(D("-5"))}, "product_cost.value"),
        ({"freight": Amount(D("5"), units=0)}, "freight.units"),
        ({"freight": Amount(D("5"), units=True)}, "freight.units"),
        ({"order_fee": Amount(D("1"), CostCurrency.HOME)}, "order_fee.currency"),
        ({"returns": Returns(rate=D("1.01"))}, "returns.rate"),
        ({"returns": Returns(refund_share=D("-0.1"))}, "returns.refund_share"),
        ({"price_tax_rate": D("0.20")}, "price_tax_rate"),  # US prices exclude tax
        ({"duty_rate": D("0.1")}, "customs_value"),  # duty needs a typed customs value
        ({"fx": None}, "fx"),  # INR costs need a rate
        ({"fx": ExchangeRate(D(0))}, "fx.rate"),
        ({"home_currency": "GBP"}, "home_currency"),
        ({"duty_payer": Payer.THIRD_PARTY}, "duty_payer"),
    ],
)
def test_invalid_inputs_are_refused(changes, field):
    assert field in _fields(replace(EX1, **changes))


@pytest.mark.parametrize(
    "changes,field",
    [
        ({"customs_value": D("80")}, "customs_value"),
        ({"duty_rate": D("0.1")}, "duty_rate"),
        ({"fx": ExchangeRate(D("1.2"))}, "fx"),  # GBP home: no rate is used
        ({"fx_fee_rate": D("0.02")}, "fx_fee_rate"),  # nothing is converted
        ({"product_cost": Amount(D("40"), CostCurrency.HOME)}, "product_cost.currency"),
        ({"home_currency": "JPY"}, "home_currency"),
        ({"returns": Returns(rate=D("0.1"), recovered_value=D("40.01"))}, "returns.recovered_value"),
    ],
)
def test_invalid_uk_inputs_are_refused(changes, field):
    assert field in _fields(replace(EX3, **changes))


def test_every_problem_is_reported_at_once():
    fields = _fields(replace(EX1, price=D(0), marketplace_fee_rate=D("-1"), fx=None))
    assert {"price", "marketplace_fee_rate", "fx"} <= fields


def test_invalid_input_raises_a_value_error():
    with pytest.raises(ValueError):
        evaluate(replace(EX1, price=D(0)))


# ---------------------------------------------------------- FX fee double count
def test_fx_fee_with_an_all_in_rate_is_double_counted():
    inputs = replace(EX1, fx=ExchangeRate(D("82.32"), includes_provider_margin=True))
    assert _codes(inputs) == {Code.FX_FEE_DOUBLE_COUNTED}


def test_uk_fx_fee_with_an_all_in_rate_is_double_counted():
    inputs = replace(EX10, fx=ExchangeRate(D("107.8"), includes_provider_margin=True))
    assert Code.FX_FEE_DOUBLE_COUNTED in _codes(inputs)


def test_all_in_rate_without_fee_is_accepted():
    result = evaluate(replace(EX1, fx=ExchangeRate(D("82.32"), includes_provider_margin=True),
                              fx_fee_rate=D(0)))
    assert result.fx_fee == 0
    assert all(line.key != "fx_cost" for line in result.lines)


# --------------------------------------------------- costs the buyer pays
def test_duty_paid_by_the_buyer_is_listed_but_not_counted():
    dap = replace(EX2, duty_payer=Payer.BUYER, duty_rate=D("0.5"), customs_value=D("1000"))
    result = evaluate(dap)
    duty = result.line("customs_duty")
    assert duty.payer is Payer.BUYER and duty.counted is False
    assert duty.amount == D("500")
    assert result.expected_profit == evaluate(EX1).expected_profit == D("58.24")
    assert result.break_even_price.exact == evaluate(EX1).break_even_price.exact


def test_sales_tax_is_paid_by_the_buyer_and_never_a_cost():
    result = evaluate(EX3)
    tax = result.line("sales_tax")
    assert tax.payer is Payer.BUYER and tax.counted is False
    assert result.expected_profit == result.price_without_tax - sum(
        line.amount for line in result.lines if line.counted
    )


def test_buyer_duty_is_not_spent_on_a_returned_order():
    returns = Returns(rate=D("0.2"))
    buyer = evaluate(replace(EX2, duty_payer=Payer.BUYER, returns=returns))
    none = evaluate(replace(EX1, returns=returns))
    assert buyer.returned_result == none.returned_result
    assert buyer.expected_profit == none.expected_profit


# ------------------------------------------------------- VAT counted once
@pytest.mark.parametrize("fee_base", list(FeeBase))
def test_vat_is_removed_exactly_once_in_both_modes(fee_base):
    seller = evaluate(replace(EX3, fee_base=fee_base))
    marketplace = evaluate(replace(EX9, fee_base=fee_base))
    assert seller.expected_profit == marketplace.expected_profit
    assert seller.sales_tax == marketplace.sales_tax == D("20")
    assert seller.payout - marketplace.payout == D("20")


def test_fee_base_without_vat():
    result = evaluate(replace(EX3, fee_base=FeeBase.PRICE_WITHOUT_TAX))
    assert result.line("marketplace_fee").amount == D("10")
    assert result.expected_profit == D("42")


def test_import_vat_is_never_created():
    assert NOT_CREATED_IN_2_0 == {"import_tax"}
    for inputs in (EX1, EX2, EX3, EX9, EX10):
        assert all(line.category != "import_tax" for line in evaluate(inputs).lines)


def test_every_line_uses_a_known_category():
    for inputs in (EX1, EX2, EX3, EX9, EX10):
        for line in evaluate(inputs).lines:
            assert line.category in CATEGORIES


# ---------------------------------------------------------------- warnings
def _dated(entered: date) -> CostModelInputs:
    return replace(EX1, fx=ExchangeRate(D("84"), entered_on=entered))


def test_rate_entered_5_days_ago_does_not_warn():
    result = evaluate(_dated(date(2026, 12, 1)), run_date=date(2026, 12, 6))
    assert result.warnings == ()
    assert result.rate_entered_on == date(2026, 12, 1)


def test_rate_entered_more_than_5_days_ago_warns():
    result = evaluate(_dated(date(2026, 12, 1)), run_date=date(2026, 12, 7))
    assert [w.code for w in result.warnings] == [Code.RATE_ENTERED_OVER_5_DAYS_AGO]


def test_a_weekend_does_not_warn():
    # Entered on a Friday, run the next Monday.
    assert evaluate(_dated(date(2026, 12, 18)), run_date=date(2026, 12, 21)).warnings == ()


def test_returns_that_improve_profit_keep_the_value_and_warn():
    inputs = CostModelInputs(
        lane=Lane.GB_GB, price=D("12"), price_tax_rate=D("0.20"), product_cost=Amount(D("20")),
        returns=Returns(rate=D("0.5"), recovered_value=D("20")),
    )
    result = evaluate(inputs)
    assert result.returns_line < 0
    assert result.expected_profit == result.profit_if_kept - result.returns_line
    assert [w.code for w in result.warnings] == [Code.RETURNS_IMPROVE_PROFIT]


# ------------------------------------------------------- rounding for display
def test_rounding_note_when_displayed_lines_do_not_add_up():
    inputs = CostModelInputs(
        lane=Lane.GB_GB, price=D("10"), product_cost=Amount(D("1.005")),
        other_costs=Amount(D("1.005")),
    )
    result = evaluate(inputs)
    # 10 - 1.01 - 1.01 = 7.98 shown, but the profit is 7.99 shown.
    assert result.display.expected_profit == D("7.99")
    assert result.rounded_for_display is True


def test_profit_and_margin_use_unrounded_values():
    inputs = CostModelInputs(
        lane=Lane.GB_GB, price=D("3"), product_cost=Amount(D("1.004")),
        other_costs=Amount(D("1.004")),
    )
    result = evaluate(inputs)
    assert result.expected_profit == D("0.992")
    # 0.992 / 3 = 33.07%; the rounded profit 0.99 / 3 would give 33.00%.
    assert result.display.expected_profit == D("0.99")
    assert result.display.margin_percent == D("33.07")


# --------------------------------------------------------- versions and switch
def test_results_carry_the_calculation_version():
    assert evaluate(EX1).calculation_version == "cost-model-2.0"


def test_feature_switch_is_a_code_constant_and_off():
    assert COST_MODEL_ENABLED is False


def _importers(package: str) -> set[str]:
    """Backend files that import ``package``, in any form."""
    found = set()
    for path in BACKEND.rglob("*.py"):
        rel = path.relative_to(BACKEND).as_posix()
        if rel.startswith(".venv/"):
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            names = []
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                base = node.module or ""
                names = [base, *(f"{base}.{alias.name}" for alias in node.names)]
            if any(package in name.split(".") for name in names):
                found.add(rel)
    return found


def test_only_the_full_costs_preview_uses_it():
    """No Studio, Legends or saved-analysis code imports the cost model. The
    one user is the preview package, which only main.py loads (behind the
    switch, see tests/fullcosts)."""
    allowed = ("finance/calc/costmodel/", "tests/calc/", "finance/fullcosts/", "tests/fullcosts/")
    assert [rel for rel in sorted(_importers("costmodel")) if not rel.startswith(allowed)] == []
    assert {rel for rel in _importers("fullcosts") if not rel.startswith("tests/")} - {
        rel for rel in _importers("fullcosts") if rel.startswith("finance/fullcosts/")
    } == {"main.py"}


def test_the_evaluator_never_imports_the_legacy_engine():
    package = BACKEND / "finance" / "calc" / "costmodel"
    for path in package.glob("*.py"):
        source = path.read_text(encoding="utf-8")
        for forbidden in ("finance.engine", "finance.studio", "finance.schemas", "finance.routes"):
            assert forbidden not in source, (path.name, forbidden)


# ------------------------------------------------ money grammar limits
@pytest.mark.parametrize(
    "changes,field",
    [
        ({"product_cost": Amount(D("1680.0000001"), CostCurrency.HOME)}, "product_cost.value"),
        ({"price": D("1e200")}, "price"),
        ({"price": D("1000000000000.01")}, "price"),
        ({"marketplace_fee_rate": D("0.12345678901234567")}, "marketplace_fee_rate"),
        ({"marketplace_fee_rate": D("10.5")}, "marketplace_fee_rate"),
        ({"fx": ExchangeRate(D("84.12345678901234567"))}, "fx.rate"),
        ({"fx": ExchangeRate(D("123456789012.1234567891"))}, "fx.rate"),
    ],
)
def test_values_outside_the_money_grammar_are_refused(changes, field):
    assert field in _fields(replace(EX1, **changes))


def test_grammar_limits_still_accept_typical_values():
    evaluate(replace(EX1, product_cost=Amount(D("1680.123456"), CostCurrency.HOME),
                     fx=ExchangeRate(D("84.1234567890123456"))))


# ------------------------------------------------------------- status
def test_status_break_even_when_profit_is_exactly_zero():
    result = evaluate(replace(EX3, price=D("12"), marketplace_fee_rate=D(0),
                              product_cost=Amount(D("10")), fulfilment=Amount()))
    assert result.expected_profit == 0
    assert result.status.value == "BREAK_EVEN"


def test_true_zero_with_repeating_rate_residue_is_break_even():
    """1 USD price, three costs of 1 INR at 3 INR per USD. Each converts to
    0.333... (60 digits), so the true profit of zero comes out as 1E-60."""
    inputs = CostModelInputs(
        lane=Lane.IN_US, price=D("1"),
        product_cost=Amount(D("1"), CostCurrency.HOME),
        other_costs=Amount(D("1"), CostCurrency.HOME),
        packaging=Amount(D("1"), CostCurrency.HOME),
        fx=ExchangeRate(D("3")),
    )
    result = evaluate(inputs)
    assert result.expected_profit != 0  # the residue is there
    assert abs(result.expected_profit) < D("1e-50")
    assert result.status.value == "BREAK_EVEN"
    assert result.status_note is None


def test_true_zero_with_residue_below_zero_is_break_even():
    """Price 2 USD, three costs of 2 INR at 3: each is 0.666...67 (rounded
    up in the 60th digit), so the true zero comes out as -4E-60."""
    inputs = CostModelInputs(
        lane=Lane.IN_US, price=D("2"),
        product_cost=Amount(D("2"), CostCurrency.HOME),
        other_costs=Amount(D("2"), CostCurrency.HOME),
        packaging=Amount(D("2"), CostCurrency.HOME),
        fx=ExchangeRate(D("3")),
    )
    result = evaluate(inputs)
    assert result.expected_profit < 0  # the residue is below zero
    assert abs(result.expected_profit) < D("1e-50")
    assert result.status.value == "BREAK_EVEN"


@pytest.mark.parametrize(
    "price,cost,status,note",
    [
        ("10", "10.004", "LOSS", "Loss of less than 0.01"),
        ("10", "10.000001", "LOSS", "Loss of less than 0.01"),
        ("10.000001", "10", "PROFITABLE", "Profit of less than 0.01"),
        ("10", "10.006", "LOSS", None),  # displays -0.01: no note needed
    ],
)
def test_real_tiny_results_keep_their_status(price, cost, status, note):
    result = evaluate(CostModelInputs(lane=Lane.GB_GB, price=D(price),
                                      product_cost=Amount(D(cost))))
    assert result.status.value == status
    assert result.status_note == note


def test_status_does_not_depend_on_the_rounded_figure():
    result = evaluate(CostModelInputs(lane=Lane.GB_GB, price=D("10"),
                                      product_cost=Amount(D("10.004"))))
    assert result.display.expected_profit == D("0.00")
    assert result.status.value == "LOSS"


# ------------------------------------------------------------ dates
def test_a_datetime_is_not_a_rate_date():
    from datetime import datetime

    inputs = replace(EX1, fx=ExchangeRate(D("84"), entered_on=datetime(2026, 12, 1, 9, 0)))
    assert "fx.entered_on" in _fields(inputs)


def test_a_rate_cannot_be_entered_after_the_run_date():
    with pytest.raises(CostModelInputError) as caught:
        evaluate(_dated(date(2026, 12, 10)), run_date=date(2026, 12, 9))
    assert caught.value.problems[0].field == "fx.entered_on"


def test_run_date_must_be_a_date():
    from datetime import datetime

    with pytest.raises(CostModelInputError):
        evaluate(EX1, run_date=datetime(2026, 12, 9, 12, 0))


# ------------------------------------------------- scope B home currency
def test_uk_costs_in_the_home_currency_are_refused():
    inputs = replace(EX10, product_cost=Amount(D("4400"), CostCurrency.HOME))
    assert "product_cost.currency" in _fields(inputs)


def test_uk_with_inr_home_has_no_break_even_rate():
    assert evaluate(EX10).break_even_rate.kind.value == "not_applicable"


# ----------------------------------------------------- remaining branches
def test_home_profit_with_a_target_per_source_quote():
    from finance.calc.costmodel import Quote

    result = evaluate(replace(EX1, fx=ExchangeRate(D("0.0125"), Quote.TARGET_PER_SOURCE)))
    assert result.expected_profit == D("56.84")  # 100 - 12 - 1.76 - 21 - 8.40
    assert result.display.home_profit == D("4547.20")  # 56.84 / 0.0125
    ber = result.break_even_rate
    assert ber.display == D("0.0367")  # 86.24 / 2352, USD per INR
    assert ber.cushion_display == D("193.33")


def test_rounding_note_when_price_parts_do_not_add_up():
    result = evaluate(CostModelInputs(lane=Lane.GB_GB, price=D("10.05"), price_tax_rate=D("0.20"),
                                      product_cost=Amount()))
    shown = result.display
    assert (shown.price_without_tax, shown.sales_tax, shown.price) == (D("8.38"), D("1.68"), D("10.05"))
    assert result.rounded_for_display is True


def test_returns_that_improve_profit_with_an_fx_fee():
    inputs = replace(EX10, price=D("12"), product_cost=Amount(D("20")),
                     returns=Returns(rate=D("0.5"), recovered_value=D("20")))
    result = evaluate(inputs)
    assert result.fx_fee > 0
    assert result.returns_line < 0
    assert Code.RETURNS_IMPROVE_PROFIT in [w.code for w in result.warnings]


def test_recovered_value_limit_uses_the_converted_product_cost():
    # 1680 INR at 84 is 20.00 USD.
    evaluate(replace(EX1, returns=Returns(rate=D("0.1"), recovered_value=D("20.00"))))
    refused = replace(EX1, returns=Returns(rate=D("0.1"), recovered_value=D("20.01")))
    assert "returns.recovered_value" in _fields(refused)


def test_recovered_value_is_ignored_when_nothing_is_returned():
    result = evaluate(replace(EX1, returns=Returns(recovered_value=D("500"))))
    assert result.expected_profit == evaluate(EX1).expected_profit
    assert result.returns_line == 0
    assert result.returned_result == evaluate(EX1).returned_result


def test_uk_insurance_rate_is_refused():
    assert "insurance_rate" in _fields(replace(EX3, insurance_rate=D("0.01")))


def test_payment_fee_per_order():
    result = evaluate(replace(EX3, payment_order_fee=Amount(D("0.30"), units=3)))
    line = result.line("payment_order_fee")
    assert line.category == "payment_fee" and line.amount == D("0.1")
    assert result.expected_profit == D("39.90")


def test_rate_source_is_none_when_no_rate_is_used():
    result = evaluate(EX3)
    assert result.rate_source is None and result.rate_entered_on is None


def test_fees_of_exactly_100_percent_and_no_costs_break_even_at_zero():
    """Profit is zero at every price, so the break-even price is 0.00. The
    legacy engine calls this impossible; the spec records the difference."""
    result = evaluate(CostModelInputs(lane=Lane.GB_GB, price=D("10"), product_cost=Amount(),
                                      marketplace_fee_rate=D("1")))
    assert result.expected_profit == 0
    assert result.break_even_price.price == D("0.00")
