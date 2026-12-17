"""Tests for the Scenario Studio service (finance/studio/service.py).

The service adds three things around the legacy engine: FX conversion of
source-currency costs, Best/Base/Worst scenario merging, and the break-even
exchange rate. Everything else (fees, profit, margin, break-even price) must
come straight from ``finance.engine``, so these tests check parity with a
direct engine call as well as the golden demo figures.

Convention under test: ``exchange_rate`` is units of SOURCE currency per one
unit of TARGET currency ("1 USD = 84 INR"); source amounts convert by division.
"""

import math

import pytest

from finance.engine import calculate_unit_economics
from finance.studio.service import (
    ScenarioInputs,
    analyse_scenarios,
)

# Golden demo: handmade leather wallet, INR -> USD.
BASE = ScenarioInputs(
    product_cost=1400,
    other_fixed_costs=100,
    shipping_cost=6,
    selling_price=36,
    platform_fee_percent=12,
    payment_fee_percent=2.9,
    exchange_rate=84,
)
BEST = {"selling_price": 38, "shipping_cost": 5, "exchange_rate": 88}
WORST = {"selling_price": 33, "shipping_cost": 8, "exchange_rate": 80}


def demo():
    return analyse_scenarios(base=BASE, best_overrides=BEST, worst_overrides=WORST)


def with_base(**changes):
    values = {**BASE.__dict__, **changes}
    return ScenarioInputs(**values)


# --------------------------------------------------------------------------
# Golden values (verified against a 60-digit Decimal reference)
# --------------------------------------------------------------------------

@pytest.mark.parametrize(
    "key, net, margin, break_even_price, fx_rate, cushion",
    [
        ("best", 10.292545, 27.0856, 25.9054, 54.8687, 37.6492),
        ("base", 6.778857, 18.8302, 28.0342, 60.8865, 27.5161),
        ("worst", 1.333000, 4.0394, 31.4336, 74.6900, 6.6375),
    ],
)
def test_golden_demo_figures(key, net, margin, break_even_price, fx_rate, cushion):
    result = demo().scenarios[key]

    assert result.net_profit == pytest.approx(net, abs=1e-5)
    assert result.profit_margin_percent == pytest.approx(margin, abs=1e-3)
    assert result.break_even_price.possible is True
    assert result.break_even_price.price == pytest.approx(break_even_price, abs=1e-3)
    assert result.break_even_fx.kind == "rate"
    assert result.break_even_fx.rate == pytest.approx(fx_rate, abs=1e-3)
    assert result.break_even_fx.cushion_percent == pytest.approx(cushion, abs=1e-2)
    assert result.status == "PROFITABLE"


def test_base_cost_breakdown_matches_the_design_figures():
    base = demo().scenarios["base"]
    lines = {line.key: line for line in base.cost_breakdown}

    assert list(lines) == [
        "productCost",
        "otherFixedCosts",
        "shipping",
        "platformFee",
        "paymentFee",
    ]
    assert lines["productCost"].amount == pytest.approx(1400 / 84)
    assert lines["otherFixedCosts"].amount == pytest.approx(100 / 84)
    assert lines["shipping"].amount == 6
    assert lines["platformFee"].amount == pytest.approx(4.32)
    assert lines["paymentFee"].amount == pytest.approx(1.044)
    assert base.revenue == 36
    assert base.total_costs == pytest.approx(29.2211, abs=1e-4)
    assert [round(line.share_percent, 1) for line in base.cost_breakdown] == [
        57.0, 4.1, 20.5, 14.8, 3.6,
    ]


def test_breakdown_lines_add_up_to_total_costs():
    for result in demo().scenarios.values():
        total = sum(line.amount for line in result.cost_breakdown)
        assert total == pytest.approx(result.total_costs)
        assert sum(line.share_percent for line in result.cost_breakdown) == pytest.approx(100)
        assert result.revenue - result.total_costs == pytest.approx(result.net_profit)


# --------------------------------------------------------------------------
# Parity with the legacy engine and FX direction
# --------------------------------------------------------------------------

@pytest.mark.parametrize("key", ["best", "base", "worst"])
def test_each_scenario_equals_a_direct_engine_call(key):
    result = demo().scenarios[key]
    inputs = result.inputs
    direct = calculate_unit_economics(
        product_cost=inputs.product_cost / inputs.exchange_rate,
        shipping_cost=inputs.shipping_cost,
        other_fixed_costs=inputs.other_fixed_costs / inputs.exchange_rate,
        selling_price=inputs.selling_price,
        platform_fee_percent=inputs.platform_fee_percent,
        payment_fee_percent=inputs.payment_fee_percent,
    )

    assert result.net_profit == direct.net_profit_per_unit
    assert result.profit_margin_percent == direct.profit_margin_percent
    assert result.total_costs == direct.total_costs
    assert result.break_even_price.price == direct.break_even_selling_price.price


def test_source_costs_convert_by_division():
    base = demo().scenarios["base"]
    assert base.converted_product_cost == pytest.approx(1400 / 84)
    assert base.converted_other_fixed_costs == pytest.approx(100 / 84)


def test_a_higher_rate_means_a_cheaper_source_currency_and_higher_profit():
    profits = [
        analyse_scenarios(
            base=with_base(exchange_rate=rate), best_overrides=None, worst_overrides=None
        ).scenarios["base"].net_profit
        for rate in (70, 80, 84, 90)
    ]
    assert profits == sorted(profits)
    assert profits[0] == pytest.approx(3.207, abs=1e-3)
    assert profits[-1] == pytest.approx(7.969, abs=1e-3)


# --------------------------------------------------------------------------
# Scenario merging
# --------------------------------------------------------------------------

def test_absent_overrides_make_a_scenario_identical_to_base():
    analysis = analyse_scenarios(base=BASE, best_overrides=None, worst_overrides={})
    base = analysis.scenarios["base"]

    for key in ("best", "worst"):
        scenario = analysis.scenarios[key]
        assert scenario.inputs == BASE
        assert scenario.changed_fields == ()
        assert scenario.net_profit == base.net_profit


def test_only_the_overridden_fields_change():
    best = demo().scenarios["best"]

    assert best.changed_fields == ("shipping_cost", "selling_price", "exchange_rate")
    assert best.inputs.selling_price == 38
    assert best.inputs.shipping_cost == 5
    assert best.inputs.exchange_rate == 88
    # untouched fields inherit from base
    assert best.inputs.product_cost == BASE.product_cost
    assert best.inputs.platform_fee_percent == BASE.platform_fee_percent


def test_none_override_values_inherit_and_equal_values_are_not_changes():
    analysis = analyse_scenarios(
        base=BASE,
        best_overrides={"selling_price": None, "shipping_cost": 6},
        worst_overrides=None,
    )
    assert analysis.scenarios["best"].changed_fields == ()
    assert analysis.scenarios["best"].inputs == BASE


def test_unknown_override_field_is_rejected():
    with pytest.raises(ValueError):
        analyse_scenarios(base=BASE, best_overrides={"tax_rate": 5}, worst_overrides=None)


# --------------------------------------------------------------------------
# Status
# --------------------------------------------------------------------------

def test_loss_status_and_negative_profit():
    result = analyse_scenarios(
        base=with_base(selling_price=20), best_overrides=None, worst_overrides=None
    ).scenarios["base"]
    assert result.net_profit < 0
    assert result.profit_margin_percent < 0
    assert result.status == "LOSS"


def test_break_even_status_when_profit_is_zero():
    # price chosen as the exact break-even price
    price = demo().scenarios["base"].break_even_price.price
    result = analyse_scenarios(
        base=with_base(selling_price=price), best_overrides=None, worst_overrides=None
    ).scenarios["base"]
    assert result.status == "BREAK_EVEN"


# --------------------------------------------------------------------------
# Break-even round trips (the closed forms must agree with the engine)
# --------------------------------------------------------------------------

def test_break_even_price_round_trip():
    price = demo().scenarios["worst"].break_even_price.price
    result = analyse_scenarios(
        base=with_base(selling_price=price, shipping_cost=8, exchange_rate=80),
        best_overrides=None,
        worst_overrides=None,
    ).scenarios["base"]
    assert result.net_profit == pytest.approx(0, abs=1e-9)


@pytest.mark.parametrize("key", ["best", "base", "worst"])
def test_break_even_fx_rate_round_trip(key):
    scenario = demo().scenarios[key]
    rate = scenario.break_even_fx.rate
    rerun = analyse_scenarios(
        base=ScenarioInputs(**{**scenario.inputs.__dict__, "exchange_rate": rate}),
        best_overrides=None,
        worst_overrides=None,
    ).scenarios["base"]

    assert rerun.net_profit == pytest.approx(0, abs=1e-9)


def test_cushion_is_negative_when_already_losing():
    result = analyse_scenarios(
        base=with_base(selling_price=20), best_overrides=None, worst_overrides=None
    ).scenarios["base"]
    fx = result.break_even_fx
    assert fx.kind == "rate"
    assert fx.rate > 84  # the source currency would have to weaken
    assert fx.cushion_percent < 0


def test_fx_break_even_is_not_applicable_without_source_costs():
    result = analyse_scenarios(
        base=with_base(product_cost=0, other_fixed_costs=0),
        best_overrides=None,
        worst_overrides=None,
    ).scenarios["base"]
    assert result.break_even_fx.kind == "not_applicable"
    assert result.break_even_fx.rate is None


def test_fx_break_even_is_unreachable_when_target_costs_exceed_net_revenue():
    # price 10, shipping 9.5, fees 14.9% => 10 * 0.851 - 9.5 < 0
    result = analyse_scenarios(
        base=with_base(selling_price=10, shipping_cost=9.5),
        best_overrides=None,
        worst_overrides=None,
    ).scenarios["base"]
    assert result.break_even_fx.kind == "unreachable"
    assert result.status == "LOSS"


def test_break_even_price_is_impossible_when_fees_reach_100_percent():
    result = analyse_scenarios(
        base=with_base(platform_fee_percent=90, payment_fee_percent=10),
        best_overrides=None,
        worst_overrides=None,
    ).scenarios["base"]
    assert result.break_even_price.possible is False
    assert result.break_even_price.price is None
    assert "100%" in result.break_even_price.reason
    assert result.break_even_fx.kind == "unreachable"


# --------------------------------------------------------------------------
# Summary and determinism
# --------------------------------------------------------------------------

def test_summary_for_the_demo():
    summary = demo().summary
    assert summary.profitable_count == 3
    assert summary.worst_case_status == "PROFITABLE"
    assert summary.margin_min_percent == pytest.approx(4.0394, abs=1e-3)
    assert summary.margin_max_percent == pytest.approx(27.0856, abs=1e-3)


def test_summary_counts_losses():
    analysis = analyse_scenarios(
        base=BASE, best_overrides=None, worst_overrides={"selling_price": 20}
    )
    assert analysis.summary.profitable_count == 2
    assert analysis.summary.worst_case_status == "LOSS"
    assert analysis.summary.margin_min_percent < 0


def test_results_are_deterministic_and_finite():
    first, second = demo(), demo()
    assert first == second
    for result in first.scenarios.values():
        for value in (
            result.net_profit,
            result.total_costs,
            result.profit_margin_percent,
            result.break_even_fx.rate,
            result.break_even_fx.cushion_percent,
        ):
            assert math.isfinite(value)


# --------------------------------------------------------------------------
# Validation delegated to the engine, plus the Studio's own exchange-rate rule
# --------------------------------------------------------------------------

@pytest.mark.parametrize("rate", [0, -1, math.nan, math.inf, -math.inf, True])
def test_invalid_exchange_rate_is_rejected(rate):
    from finance.studio.service import InvalidStudioInputError

    with pytest.raises(InvalidStudioInputError):
        analyse_scenarios(
            base=with_base(exchange_rate=rate), best_overrides=None, worst_overrides=None
        )


def test_an_invalid_override_is_rejected_for_that_scenario():
    from finance.studio.service import InvalidStudioInputError

    with pytest.raises(InvalidStudioInputError):
        analyse_scenarios(
            base=BASE, best_overrides=None, worst_overrides={"exchange_rate": 0}
        )


@pytest.mark.parametrize(
    "changes",
    [
        {"product_cost": -1},
        {"shipping_cost": -0.01},
        {"selling_price": 0},
        {"platform_fee_percent": -5},
    ],
)
def test_engine_rules_still_apply(changes):
    from finance.engine import InvalidUnitEconomicsInputError

    with pytest.raises(InvalidUnitEconomicsInputError):
        analyse_scenarios(
            base=with_base(**changes), best_overrides=None, worst_overrides=None
        )
