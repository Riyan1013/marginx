"""Exchange-rate quote in both directions, and the supported-currency list.

Golden scenarios are worked out by hand in the comments; the expected values
are written as the plain arithmetic of those steps, never taken from the engine.
Fees in every scenario: platform 12% + payment 2.9% = 14.9% of the price.
"""

import copy

import pytest
from fastapi.testclient import TestClient

from finance.studio.currencies import SUPPORTED_CURRENCIES, minor_units
from finance.studio.sensitivity import analyse_sensitivity
from finance.studio.service import InvalidStudioInputError, ScenarioInputs, analyse_inputs, analyse_scenarios
from main import app

client = TestClient(app)

# G1, India -> USA: INR costs, USD sales, "1 USD = 84 INR" -> source_per_target, r = 84
G1 = ScenarioInputs(
    product_cost=1400,
    other_fixed_costs=100,
    shipping_cost=6,
    selling_price=36,
    platform_fee_percent=12,
    payment_fee_percent=2.9,
    exchange_rate=84,
)
# G3, USA -> India: USD costs, INR sales, "1 USD = 84 INR" -> target_per_source, r = 84
G3 = ScenarioInputs(
    product_cost=20,
    other_fixed_costs=1.5,
    shipping_cost=350,
    selling_price=4000,
    platform_fee_percent=12,
    payment_fee_percent=2.9,
    exchange_rate=84,
)


def test_g1_india_to_usa_by_hand():
    s = analyse_inputs(G1, quote="source_per_target")
    # converted = 1,500 INR / 84 = 17.857142...; fees = 36 * 0.149 = 5.364
    assert s.converted_product_cost == pytest.approx(1400 / 84, abs=1e-9)
    assert s.converted_other_fixed_costs == pytest.approx(100 / 84, abs=1e-9)
    assert s.total_costs == pytest.approx(1500 / 84 + 6 + 5.364, abs=1e-9)
    # profit = 36 * 0.851 - 6 - 1500/84 = 24.636 - 17.857142... = 6.778857...
    assert s.net_profit == pytest.approx(24.636 - 1500 / 84, abs=1e-9)
    assert s.net_profit == pytest.approx(6.778857, abs=1e-6)
    assert s.profit_margin_percent == pytest.approx(6.778857142857 / 36 * 100, abs=1e-6)
    assert s.break_even_price.price == pytest.approx((1500 / 84 + 6) / 0.851, abs=1e-9)
    # r* = 1500 / 24.636 = 60.8865...; cushion = (84 - r*) / 84 (the INR-per-USD rate falling)
    assert s.break_even_fx.rate == pytest.approx(1500 / 24.636, abs=1e-9)
    assert s.break_even_fx.cushion_percent == pytest.approx((84 - 1500 / 24.636) / 84 * 100, abs=1e-9)
    assert s.status == "PROFITABLE"


def test_g1_is_unchanged_by_the_default_quote():
    assert analyse_inputs(G1) == analyse_inputs(G1, quote="source_per_target")


def test_g3_usa_to_india_by_hand():
    s = analyse_inputs(G3, quote="target_per_source")
    # converted = $20 * 84 = 1,680 INR and $1.50 * 84 = 126 INR
    assert s.converted_product_cost == pytest.approx(1680, abs=1e-9)
    assert s.converted_other_fixed_costs == pytest.approx(126, abs=1e-9)
    lines = {line.key: line.amount for line in s.cost_breakdown}
    assert lines["platformFee"] == pytest.approx(480, abs=1e-9)  # 4000 * 12%
    assert lines["paymentFee"] == pytest.approx(116, abs=1e-9)  # 4000 * 2.9%
    # total = 1,806 + 350 + 596 = 2,752; profit = 1,248; margin = 31.2%
    assert s.total_costs == pytest.approx(2752, abs=1e-9)
    assert s.net_profit == pytest.approx(1248, abs=1e-9)
    assert s.profit_margin_percent == pytest.approx(31.2, abs=1e-9)
    assert s.break_even_price.price == pytest.approx((1806 + 350) / 0.851, abs=1e-9)
    # r* = (4000 * 0.851 - 350) / 21.5 = 3054 / 21.5 = 142.0465...
    # cushion = (r* - 84) / 84: how far INR per USD can RISE (USD strengthening) before profit is zero
    assert s.break_even_fx.kind == "rate"
    assert s.break_even_fx.rate == pytest.approx(3054 / 21.5, abs=1e-9)
    assert s.break_even_fx.cushion_percent == pytest.approx((3054 / 21.5 - 84) / 84 * 100, abs=1e-9)
    assert s.break_even_fx.cushion_percent == pytest.approx(69.10299, abs=1e-5)
    assert s.status == "PROFITABLE"


def test_g3_entered_in_either_quote_gives_the_same_profit():
    native = analyse_inputs(G3, quote="target_per_source")
    reciprocal = analyse_inputs(
        ScenarioInputs(**{**G3.__dict__, "exchange_rate": 1 / 84}), quote="source_per_target"
    )
    for name in ("converted_product_cost", "total_costs", "net_profit", "profit_margin_percent"):
        assert getattr(reciprocal, name) == pytest.approx(getattr(native, name), abs=1e-9)
    assert reciprocal.status == native.status
    # the break-even rates are the same rate written both ways
    assert reciprocal.break_even_fx.rate * native.break_even_fx.rate == pytest.approx(1, abs=1e-12)
    # but the cushion is a percentage of the rate as written, so it differs: 40.86% vs 69.10%
    assert reciprocal.break_even_fx.cushion_percent == pytest.approx((1 - 84 / (3054 / 21.5)) * 100, abs=1e-9)
    assert reciprocal.break_even_fx.cushion_percent == pytest.approx(40.86444, abs=1e-5)


def test_g2_the_reported_inputs_are_g1_with_new_labels():
    """USD costs of 1,500 and an INR price of 36 at "84 USD per INR" are the
    demo's numbers: the engine gives the demo's result because those ARE the
    inputs, not because a cached result was reused."""
    assert analyse_inputs(G1, quote="source_per_target").net_profit == pytest.approx(6.778857, abs=1e-6)


def test_target_per_source_losing_scenario():
    # $40 cost, INR 4,000 price: 3054 - 40 * 84 = 3054 - 3360 = -306 INR
    inputs = ScenarioInputs(**{**G3.__dict__, "product_cost": 38.5})
    s = analyse_inputs(inputs, quote="target_per_source")
    assert s.net_profit == pytest.approx(3054 - 40 * 84, abs=1e-9)
    assert s.status == "LOSS"
    # r* = 3054 / 40 = 76.35 is below 84: the rate must FALL; cushion negative
    assert s.break_even_fx.rate == pytest.approx(76.35, abs=1e-9)
    assert s.break_even_fx.cushion_percent == pytest.approx((76.35 - 84) / 84 * 100, abs=1e-9)
    assert s.break_even_fx.cushion_percent < 0


@pytest.mark.parametrize("quote", ["source_per_target", "target_per_source"])
def test_break_even_round_trip_in_both_quotes(quote):
    inputs = G1 if quote == "source_per_target" else G3
    rate = analyse_inputs(inputs, quote=quote).break_even_fx.rate
    at_break_even = analyse_inputs(ScenarioInputs(**{**inputs.__dict__, "exchange_rate": rate}), quote=quote)
    assert at_break_even.net_profit == pytest.approx(0, abs=1e-9)
    assert at_break_even.status == "BREAK_EVEN"


def test_unreachable_and_not_applicable_in_target_per_source():
    unreachable = ScenarioInputs(**{**G3.__dict__, "shipping_cost": 3404})  # 4000 * 0.851 - 3404 = 0
    assert analyse_inputs(unreachable, quote="target_per_source").break_even_fx.kind == "unreachable"
    no_costs = ScenarioInputs(**{**G3.__dict__, "product_cost": 0, "other_fixed_costs": 0})
    assert analyse_inputs(no_costs, quote="target_per_source").break_even_fx.kind == "not_applicable"


def test_profit_moves_the_opposite_way_with_the_rate_in_target_per_source():
    profits = [
        analyse_inputs(ScenarioInputs(**{**G3.__dict__, "exchange_rate": r}), quote="target_per_source").net_profit
        for r in (70, 80, 84, 90, 100)
    ]
    assert profits == sorted(profits, reverse=True)  # a stronger USD (more INR per USD) costs more


def test_sensitivity_in_target_per_source():
    result = analyse_sensitivity(G3, quote="target_per_source")
    assert result.quote == "target_per_source"
    assert result.baseline.net_profit == pytest.approx(1248, abs=1e-9)
    driver = next(d for d in result.drivers if d.field == "exchange_rate")
    assert (driver.low_value, driver.high_value) == pytest.approx((75.6, 92.4))
    # 21.5 USD * 8.4 INR per step = 180.6 INR either way
    assert driver.low_net_profit == pytest.approx(1248 + 21.5 * 8.4, abs=1e-9)
    assert driver.high_net_profit == pytest.approx(1248 - 21.5 * 8.4, abs=1e-9)
    rates = [p.rate for p in result.fx_curve]
    assert rates == sorted(rates) and 84 in rates and 3054 / 21.5 in rates
    profits = [p.net_profit for p in result.fx_curve]
    assert profits == sorted(profits, reverse=True)


def test_unknown_quote_is_rejected():
    with pytest.raises(InvalidStudioInputError):
        analyse_inputs(G1, quote="per_unit")  # type: ignore[arg-type]
    with pytest.raises(InvalidStudioInputError):
        analyse_scenarios(base=G1, best_overrides=None, worst_overrides=None, quote="x")  # type: ignore[arg-type]


# ---------------------------------------------------------------- API

G3_PAYLOAD = {
    "productName": "Linen shirt",
    "sourceCurrency": "USD",
    "targetCurrency": "INR",
    "exchangeRateQuote": "target_per_source",
    "base": {
        "productCost": 20,
        "otherFixedCosts": 1.5,
        "shippingCost": 350,
        "sellingPrice": 4000,
        "platformFeePercent": 12,
        "paymentFeePercent": 2.9,
        "exchangeRate": 84,
    },
}


def g3_payload(**changes):
    body = copy.deepcopy(G3_PAYLOAD)
    body.update(changes)
    return body


def test_api_usa_to_india():
    response = client.post("/api/v1/studio/analysis", json=g3_payload())
    assert response.status_code == 200
    data = response.json()
    assert data["exchangeRateQuote"] == "target_per_source"
    base = data["scenarios"]["base"]
    assert base["netProfit"] == pytest.approx(1248, abs=1e-9)
    assert base["converted"]["productCost"] == pytest.approx(1680, abs=1e-9)
    assert base["breakEven"]["exchangeRate"]["rate"] == pytest.approx(3054 / 21.5, abs=1e-9)


def test_api_defaults_to_source_per_target():
    body = g3_payload(sourceCurrency="INR", targetCurrency="USD")
    del body["exchangeRateQuote"]
    body["base"].update(productCost=1400, otherFixedCosts=100, shippingCost=6, sellingPrice=36)
    data = client.post("/api/v1/studio/analysis", json=body).json()
    assert data["exchangeRateQuote"] == "source_per_target"
    assert data["scenarios"]["base"]["netProfit"] == pytest.approx(6.778857, abs=1e-6)


def test_api_rejects_an_unknown_quote():
    response = client.post("/api/v1/studio/analysis", json=g3_payload(exchangeRateQuote="usd_per_inr"))
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "exchangeRateQuote"]


@pytest.mark.parametrize("field", ["sourceCurrency", "targetCurrency"])
def test_api_rejects_an_unsupported_currency(field):
    response = client.post("/api/v1/studio/analysis", json=g3_payload(**{field: "XYZ"}))
    assert response.status_code == 422
    error = response.json()["detail"][0]
    assert error["loc"] == ["body", field]
    assert "XYZ is not a supported currency" in error["msg"] and "INR" in error["msg"]


def test_api_same_currency_is_still_rejected():
    response = client.post("/api/v1/studio/analysis", json=g3_payload(targetCurrency="USD"))
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "targetCurrency"]


def test_api_sensitivity_uses_the_quote():
    response = client.post("/api/v1/studio/sensitivity", json={"analysis": g3_payload()})
    assert response.status_code == 200
    data = response.json()
    assert data["exchangeRateQuote"] == "target_per_source"
    assert data["baseline"]["breakEvenExchangeRate"]["cushionPercent"] == pytest.approx(69.10299, abs=1e-5)


def test_currencies_endpoint():
    response = client.get("/api/v1/studio/currencies")
    assert response.status_code == 200
    data = response.json()
    codes = [c["code"] for c in data["currencies"]]
    assert codes == sorted(codes) and set(codes) == set(SUPPORTED_CURRENCIES)
    assert {"code": "JPY", "name": "Japanese yen", "minorUnits": 0} in data["currencies"]
    assert data["exchangeRateQuotes"] == ["source_per_target", "target_per_source"]


def test_minor_units():
    assert minor_units("JPY") == 0 and minor_units("INR") == 2 and minor_units("ZZZ") == 2
