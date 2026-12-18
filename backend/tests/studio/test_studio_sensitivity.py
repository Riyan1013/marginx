"""Tests for the Studio sensitivity analysis (service and POST /api/v1/studio/sensitivity).

Every sensitivity figure must equal a direct engine run with one input
changed; these tests check that parity, the golden demo values (verified by
hand), the curve geometry and the API contract.
"""

import copy
import math
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from finance.studio.sensitivity import FX_CURVE_POINTS, analyse_sensitivity
from finance.studio.service import INPUT_FIELDS, ScenarioInputs, analyse_inputs, analyse_scenarios
from main import app

DEMO = ScenarioInputs(
    product_cost=1400,
    other_fixed_costs=100,
    shipping_cost=6,
    selling_price=36,
    platform_fee_percent=12,
    payment_fee_percent=2.9,
    exchange_rate=84,
)


def by_field(result):
    return {driver.field: driver for driver in result.drivers}


# --------------------------------------------------------------------------
# Service: drivers
# --------------------------------------------------------------------------

def test_baseline_is_the_scenario_itself():
    result = analyse_sensitivity(DEMO)
    assert result.baseline.net_profit == analyse_inputs(DEMO).net_profit
    assert result.baseline.net_profit == pytest.approx(6.778857142857, abs=1e-9)


def test_golden_driver_values_and_ranking():
    result = analyse_sensitivity(DEMO)
    assert [d.field for d in result.drivers] == [
        "selling_price",
        "exchange_rate",
        "product_cost",
        "shipping_cost",
        "platform_fee_percent",
        "other_fixed_costs",
        "payment_fee_percent",
    ]
    price = by_field(result)["selling_price"]
    assert (price.low_value, price.high_value) == pytest.approx((32.4, 39.6))
    # Hand check: 32.4 - 1500/84 - 6 - 0.149 * 32.4 = 3.715257...
    assert price.low_net_profit == pytest.approx(3.715257142857, abs=1e-9)
    assert price.high_net_profit == pytest.approx(9.842457142857, abs=1e-9)
    assert price.swing == pytest.approx(6.1272, abs=1e-9)
    product = by_field(result)["product_cost"]
    assert product.swing == pytest.approx(280 / 84, abs=1e-9)  # 10% of 1400 INR at 84


@pytest.mark.parametrize("field", INPUT_FIELDS)
def test_every_driver_matches_a_direct_engine_run(field):
    driver = by_field(analyse_sensitivity(DEMO))[field]
    value = getattr(DEMO, field)
    assert driver.low_value == pytest.approx(value * 0.9)
    assert driver.low_net_profit == analyse_inputs(replace(DEMO, **{field: driver.low_value})).net_profit
    assert driver.high_net_profit == analyse_inputs(replace(DEMO, **{field: driver.high_value})).net_profit
    assert driver.swing == abs(driver.high_net_profit - driver.low_net_profit)


def test_driver_directions():
    drivers = by_field(analyse_sensitivity(DEMO))
    for revenue_side in ("selling_price", "exchange_rate"):  # higher rate = weaker source currency
        assert drivers[revenue_side].high_net_profit > drivers[revenue_side].low_net_profit
    for cost in ("product_cost", "other_fixed_costs", "shipping_cost", "platform_fee_percent", "payment_fee_percent"):
        assert drivers[cost].high_net_profit < drivers[cost].low_net_profit


def test_drivers_are_sorted_by_swing():
    swings = [d.swing for d in analyse_sensitivity(DEMO).drivers]
    assert swings == sorted(swings, reverse=True)


def test_step_percent_changes_the_moves():
    driver = by_field(analyse_sensitivity(DEMO, step_percent=20))["selling_price"]
    assert (driver.low_value, driver.high_value) == pytest.approx((28.8, 43.2))


def test_fee_above_100_percent_is_capped():
    driver = by_field(analyse_sensitivity(replace(DEMO, platform_fee_percent=95)))["platform_fee_percent"]
    assert driver.high_value == 100
    assert driver.capped is True
    assert by_field(analyse_sensitivity(DEMO))["platform_fee_percent"].capped is False


def test_zero_input_has_no_swing():
    driver = by_field(analyse_sensitivity(replace(DEMO, other_fixed_costs=0)))["other_fixed_costs"]
    assert driver.low_value == driver.high_value == 0
    assert driver.swing == 0


@pytest.mark.parametrize("step", [0, -5, 100, 150, math.nan])
def test_invalid_step_percent(step):
    with pytest.raises(ValueError):
        analyse_sensitivity(DEMO, step_percent=step)


def test_deterministic():
    assert analyse_sensitivity(DEMO) == analyse_sensitivity(DEMO)


# --------------------------------------------------------------------------
# Service: FX curve
# --------------------------------------------------------------------------

def test_fx_curve_passes_through_current_and_break_even_rates():
    result = analyse_sensitivity(DEMO)
    curve = result.fx_curve
    rates = [p.rate for p in curve]
    assert rates == sorted(rates)
    assert len(curve) == FX_CURVE_POINTS + 2

    current = next(p for p in curve if p.rate == DEMO.exchange_rate)
    assert current.net_profit == result.baseline.net_profit

    r_star = result.baseline.break_even_fx.rate
    assert r_star == pytest.approx(60.886507549927, abs=1e-9)
    crossing = next(p for p in curve if p.rate == r_star)
    assert abs(crossing.net_profit) < 1e-9
    assert crossing.status == "BREAK_EVEN"
    # Range covers 70%-130% of the rate and extends 10% beyond r*.
    assert rates[0] == pytest.approx(r_star * 0.9)
    assert rates[-1] == pytest.approx(84 * 1.3)


def test_fx_curve_points_match_engine_and_rise_with_the_rate():
    curve = analyse_sensitivity(DEMO).fx_curve
    for point in curve:
        direct = analyse_inputs(replace(DEMO, exchange_rate=point.rate))
        assert point.net_profit == direct.net_profit
        assert point.margin_percent == direct.profit_margin_percent
        assert point.status == direct.status
    profits = [p.net_profit for p in curve]
    assert all(later > earlier for earlier, later in zip(profits, profits[1:]))


def test_fx_curve_skips_a_far_away_break_even_rate():
    far = replace(DEMO, selling_price=100)  # r* = 1500 / (100*0.851 - 6) ~ 18.96, below 35% of 84
    result = analyse_sensitivity(far)
    r_star = result.baseline.break_even_fx.rate
    assert r_star < 84 * 0.35
    assert all(p.rate != r_star for p in result.fx_curve)
    assert result.fx_curve[0].rate == pytest.approx(84 * 0.7)


def test_fx_curve_is_flat_without_source_costs():
    result = analyse_sensitivity(replace(DEMO, product_cost=0, other_fixed_costs=0))
    assert result.baseline.break_even_fx.kind == "not_applicable"
    assert len({p.net_profit for p in result.fx_curve}) == 1
    assert by_field(result)["exchange_rate"].swing == 0


def test_unreachable_break_even_rate_curve_is_all_loss():
    result = analyse_sensitivity(replace(DEMO, shipping_cost=40))  # price 36 cannot cover shipping
    assert result.baseline.break_even_fx.kind == "unreachable"
    assert all(p.status == "LOSS" for p in result.fx_curve)


# --------------------------------------------------------------------------
# API
# --------------------------------------------------------------------------

ENDPOINT = "/api/v1/studio/sensitivity"
ANALYSIS = {
    "productName": "Handmade Leather Wallet",
    "sourceCurrency": "INR",
    "targetCurrency": "USD",
    "base": {
        "productCost": 1400,
        "otherFixedCosts": 100,
        "shippingCost": 6,
        "sellingPrice": 36,
        "platformFeePercent": 12,
        "paymentFeePercent": 2.9,
        "exchangeRate": 84,
    },
    "best": {"sellingPrice": 38, "shippingCost": 5, "exchangeRate": 88},
    "worst": {"sellingPrice": 33, "shippingCost": 8, "exchangeRate": 80},
}
client = TestClient(app)


def body(**changes):
    data = {"analysis": copy.deepcopy(ANALYSIS)}
    data.update(changes)
    return data


def test_api_default_is_base_scenario():
    response = client.post(ENDPOINT, json=body())
    assert response.status_code == 200
    data = response.json()
    assert data["scenario"] == "base"
    assert data["stepPercent"] == 10
    assert (data["sourceCurrency"], data["targetCurrency"]) == ("INR", "USD")
    assert data["baseline"]["netProfit"] == pytest.approx(6.778857142857, abs=1e-9)
    assert data["baseline"]["breakEvenExchangeRate"]["kind"] == "rate"
    assert data["drivers"][0] == {
        "field": "sellingPrice",
        "label": "Selling price",
        "lowValue": pytest.approx(32.4),
        "highValue": pytest.approx(39.6),
        "lowNetProfit": pytest.approx(3.715257142857, abs=1e-9),
        "highNetProfit": pytest.approx(9.842457142857, abs=1e-9),
        "swing": pytest.approx(6.1272, abs=1e-9),
        "capped": False,
    }
    assert {d["field"] for d in data["drivers"]} == {
        "productCost",
        "otherFixedCosts",
        "shippingCost",
        "sellingPrice",
        "platformFeePercent",
        "paymentFeePercent",
        "exchangeRate",
    }
    assert set(data["fxCurve"][0]) == {"rate", "netProfit", "marginPercent", "status"}


@pytest.mark.parametrize("scenario", ["best", "base", "worst"])
def test_api_uses_the_effective_inputs_of_the_chosen_scenario(scenario):
    analysis = client.post("/api/v1/studio/analysis", json=ANALYSIS).json()
    expected = analysis["scenarios"][scenario]
    data = client.post(ENDPOINT, json=body(scenario=scenario)).json()
    assert data["scenario"] == scenario
    assert data["baseline"]["netProfit"] == expected["netProfit"]
    assert data["baseline"]["inputs"] == expected["inputs"]


def test_api_matches_the_service():
    data = client.post(ENDPOINT, json=body(scenario="worst", stepPercent=15)).json()
    analysis = analyse_scenarios(
        base=ScenarioInputs(**{
            "product_cost": 1400, "other_fixed_costs": 100, "shipping_cost": 6, "selling_price": 36,
            "platform_fee_percent": 12, "payment_fee_percent": 2.9, "exchange_rate": 84,
        }),
        best_overrides=None,
        worst_overrides={"selling_price": 33, "shipping_cost": 8, "exchange_rate": 80},
    )
    expected = analyse_sensitivity(analysis.scenarios["worst"].inputs, step_percent=15)
    assert [d["swing"] for d in data["drivers"]] == [d.swing for d in expected.drivers]
    assert [p["netProfit"] for p in data["fxCurve"]] == [p.net_profit for p in expected.fx_curve]


@pytest.mark.parametrize(
    "changes",
    [
        {"scenario": "median"},
        {"stepPercent": 0},
        {"stepPercent": 60},
        {"stepPercent": True},
        {"stepPercent": "10"},
        {"unexpected": 1},
    ],
)
def test_api_rejects_bad_options(changes):
    response = client.post(ENDPOINT, json=body(**changes))
    assert response.status_code == 422
    for item in response.json()["detail"]:
        assert set(item) <= {"type", "loc", "msg", "url"}


def test_api_reports_analysis_field_errors_with_their_location():
    data = body()
    data["analysis"]["base"]["sellingPrice"] = 0
    response = client.post(ENDPOINT, json=data)
    assert response.status_code == 422
    assert ["body", "analysis", "base", "sellingPrice"] in [item["loc"] for item in response.json()["detail"]]


def test_api_requires_the_analysis():
    assert client.post(ENDPOINT, json={"scenario": "base"}).status_code == 422
