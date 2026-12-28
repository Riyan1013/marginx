"""POST /api/v1/cost-model/evaluate: the Full costs preview, through the API.

These tests build their own app and set the switch themselves, so they check
the route whatever the released value is. One test checks the released app.
"""

from __future__ import annotations

import random
import sys
from dataclasses import replace
from datetime import date, datetime, timezone
from decimal import Decimal as D
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.testclient import TestClient

from finance.calc.costmodel import evaluate, vocab
from finance.engine import calculate_unit_economics
from finance.fullcosts import include_full_costs
from finance.fullcosts import service
from finance.fullcosts.schemas import FullCostsRequest
from finance.safety import install_safety
from finance.safety.limits import MINUTE, STUDIO_RULES, Rule
from main import app as real_app
from main import validation_exception_handler

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "calc"))
from costmodel_cases import EXAMPLES  # noqa: E402

URL = "/api/v1/cost-model/evaluate"

INDIA = {
    "sellingMethod": "IN_US_DAP", "price": "100.00", "productCost": "1680", "freight": "672",
    "marketplaceFeePercent": "12", "paymentFeePercent": "0", "exchangeRate": "84",
    "fxFeePercent": "2", "returnRatePercent": "0",
}
UK = {
    "sellingMethod": "GB_GB_SELLER_VAT", "price": "120.00", "vatRatePercent": "20", "productCost": "40.00",
    "fulfilment": "8.00", "marketplaceFeePercent": "10", "paymentFeePercent": "0", "returnRatePercent": "0",
}
DDP = {**INDIA, "sellingMethod": "IN_US_DDP", "customsValue": "80.00", "dutyRatePercent": "10"}

#: The ten examples of docs/COST-MODEL.md section 14, as requests.
REQUESTS = {
    "1 IN-US DAP": INDIA,
    "2 IN-US DDP": DDP,
    "3 UK seller VAT": UK,
    "4 UK 5% returns": {**UK, "returnRatePercent": "5", "returnShipping": "8.00", "recoveredValue": "20.00"},
    "5 no new costs": {
        "sellingMethod": "IN_US_DAP", "price": "36.00", "productCost": "1400", "otherCosts": "100",
        "freight": "6.00", "freightCurrency": "USD", "marketplaceFeePercent": "12", "paymentFeePercent": "2.9",
        "exchangeRate": "84", "fxFeePercent": "0", "returnRatePercent": "0",
    },
    "6 loss": {**INDIA, "price": "30.00"},
    "7 order fee 3 units": {**UK, "marketplaceFeePerOrder": "1.50", "unitsPerOrder": 3},
    "8 all-in rate": {
        **{k: v for k, v in INDIA.items() if k != "fxFeePercent"}, "exchangeRate": "82.32", "rateIncludesMargin": True,
    },
    "9 UK marketplace VAT": {**UK, "sellingMethod": "GB_GB_MARKETPLACE_VAT"},
    "10 UK payout to INR": {
        **UK, "sellingMethod": "GB_GB_MARKETPLACE_VAT", "homeCurrency": "INR", "exchangeRate": "110", "fxFeePercent": "2",
    },
}

#: Quick estimate (today's engine) for each example, worked out by hand.
QUICK = {
    "1 IN-US DAP": "60.00", "2 IN-US DDP": "60.00", "3 UK seller VAT": "60.00", "4 UK 5% returns": "60.00",
    "5 no new costs": "6.78", "6 loss": "-1.60", "7 order fee 3 units": "60.00", "8 all-in rate": "59.43",
    "9 UK marketplace VAT": "60.00", "10 UK payout to INR": "60.00",
}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(vocab, "COST_MODEL_ENABLED", True)
    app = FastAPI()
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    assert include_full_costs(app) is True
    install_safety(app)
    return TestClient(app)


def ok(client, body):
    response = client.post(URL, json=body)
    assert response.status_code == 200, response.text
    return response.json()


def problems(client, body):
    response = client.post(URL, json=body)
    assert response.status_code == 422, response.text
    return {item["loc"][-1]: item["msg"] for item in response.json()["detail"]}


def check_steps(data):
    """The displayed steps add up exactly, and end at the displayed profit."""
    steps = data["steps"]
    assert [s["kind"] for s in steps] == ["start"] + ["change"] * (len(steps) - 2) + ["end"]
    assert steps[0]["amount"] == data["quickEstimate"]["profit"]
    assert steps[-1]["amount"] == data["result"]["profit"]
    running = D(steps[0]["amount"])
    for step in steps[1:-1]:
        running += D(step["amount"])
        assert D(step["after"]) == running
    assert running == D(steps[-1]["amount"])
    assert D(data["difference"]) == D(steps[0]["amount"]) - D(steps[-1]["amount"])


# ------------------------------------------------------------ the switch
def test_the_released_app_serves_the_route():
    assert vocab.COST_MODEL_ENABLED is True
    assert ok(TestClient(real_app), INDIA)["result"]["profit"] == "58.24"
    assert URL in real_app.openapi()["paths"]


def test_the_route_does_not_exist_while_the_switch_is_off(monkeypatch):
    monkeypatch.setattr(vocab, "COST_MODEL_ENABLED", False)
    app = FastAPI()
    assert include_full_costs(app) is False
    assert TestClient(app).post(URL, json=INDIA).status_code == 404
    assert not any("cost-model" in path for path in app.openapi()["paths"])


# ------------------------------------------------------------ the ten examples
@pytest.mark.parametrize("name", list(EXAMPLES))
def test_spec_example(client, name):
    inputs, expected = EXAMPLES[name]
    data = ok(client, REQUESTS[name])
    result = data["result"]
    assert D(result["profit"]) == expected.profit
    assert D(result["marginPercent"]) == expected.margin
    assert D(result["marginWithTaxPercent"]) == expected.margin_with_tax
    assert D(result["payout"]) == expected.payout
    assert D(result["breakEvenPrice"]["price"]) == expected.break_even
    assert D(result["breakEvenPrice"]["exact"]) == expected.break_even_exact
    if expected.break_even_rate is None:
        assert result["breakEvenRate"]["kind"] == "not_applicable"
    else:
        assert D(result["breakEvenRate"]["rate"]) == expected.break_even_rate
        assert D(result["breakEvenRate"]["cushionPercent"]) == expected.cushion
    if expected.home_profit is not None:
        assert D(result["homeProfit"]) == expected.home_profit
    assert data["quickEstimate"]["profit"] == QUICK[name]
    assert data["calculationVersion"] == "cost-model-2.0"
    assert data["quickEstimate"]["calculationVersion"] == "legacy-1.0"
    assert data["notice"] == "Estimate. Tax and duty rules have not been professionally checked."
    check_steps(data)


@pytest.mark.parametrize("name", list(EXAMPLES))
def test_the_request_reaches_the_evaluator_unchanged(name):
    """Same full result, unrounded, as the approved example inputs."""
    inputs, _ = EXAMPLES[name]
    assert evaluate(service.to_inputs(FullCostsRequest(**REQUESTS[name]))) == evaluate(inputs)


def test_every_seller_line_has_a_rule_and_a_base(client):
    lines = {line["key"]: line for line in ok(client, {
        **DDP, "returnRatePercent": "5", "insurancePercent": "1", "insurance": "0.5",
        "brokeragePerShipment": "30", "unitsPerShipment": 10, "advertisingPercent": "8", "fulfilment": "3",
        "marketplaceFeePerOrder": "0.99", "paymentFeePerOrder": "0.30", "otherCosts": "84", "packaging": "42",
    })["lines"]}
    assert set(lines) == {
        "product_cost", "freight", "packaging", "other", "fulfilment", "insurance", "brokerage", "customs_duty",
        "marketplace_fee", "payment_fee", "order_fee", "payment_order_fee", "fx_cost", "advertising", "returns",
    }
    assert all(line["label"] and line["rule"] and line["base"] for line in lines.values())
    assert (lines["product_cost"]["rule"], lines["product_cost"]["base"]) == (
        "Amount you typed, converted to USD", "₹1,680.00 per unit ÷ 84")
    assert (lines["customs_duty"]["rule"], lines["customs_duty"]["base"], lines["customs_duty"]["amount"]) == (
        "10% of the customs value", "Customs value $80.00", "8.00")
    assert (lines["brokerage"]["base"], lines["brokerage"]["amount"]) == ("$30.00 per shipment ÷ 10 units", "3.00")
    assert lines["insurance"]["rule"] == "Amount you typed + 1% of the customs value"
    assert lines["marketplace_fee"]["rule"] == "12% of the price"


# ------------------------------------------------------------ not your cost
def test_buyer_paid_duty_is_listed_apart_and_never_counted(client):
    plain = ok(client, INDIA)
    duty = {**INDIA, "customsValue": "80.00", "dutyRatePercent": "10"}
    listed = ok(client, duty)
    assert listed["result"] == plain["result"] and listed["steps"] == plain["steps"]
    assert "customs_duty" not in {line["key"] for line in listed["lines"]}
    item = {i["key"]: i for i in listed["notYourCost"]}["customs_duty"]
    assert item["amount"] == "8.00"
    missing = {i["key"]: i for i in plain["notYourCost"]}["customs_duty"]
    assert missing["amount"] is None and "More costs" in missing["explanation"]


def test_vat_is_the_buyers_and_says_who_pays_it_over(client):
    seller = ok(client, UK)["notYourCost"]
    market = ok(client, REQUESTS["9 UK marketplace VAT"])["notYourCost"]
    assert [i["key"] for i in seller] == [i["key"] for i in market] == ["sales_tax"]
    assert seller[0]["amount"] == "20.00"
    assert "you pay it to the tax office" in seller[0]["explanation"]
    assert "marketplace keeps it" in market[0]["explanation"]


# ------------------------------------------------------------ the steps
def test_the_steps_name_each_missing_cost(client):
    steps = ok(client, {**DDP, "returnRatePercent": "5"})["steps"]
    assert [s["key"] for s in steps] == ["quick_estimate", "customs_duty", "fx_cost", "returns", "real_profit"]
    uk = ok(client, REQUESTS["4 UK 5% returns"])["steps"]
    assert [(s["key"], s["amount"]) for s in uk] == [
        ("quick_estimate", "60.00"), ("sales_tax", "-20.00"), ("returns", "-3.80"), ("real_profit", "36.20")]


def test_fees_charged_without_vat_are_a_step_in_the_sellers_favour(client):
    data = ok(client, {**UK, "feeBase": "price_without_tax"})
    assert data["result"]["profit"] == "42.00"
    assert ("fee_base", "2.00") in [(s["key"], s["amount"]) for s in data["steps"]]
    check_steps(data)


def test_a_rounding_step_carries_the_missing_cent(client):
    data = ok(client, {**INDIA, "price": "10.00", "fxFeePercent": "1.05", "marketplaceFeePerOrder": "0.125",
                       "advertisingPerUnit": "0.125", "productCost": "84", "freight": "0"})
    assert "rounding" in [s["key"] for s in data["steps"]]
    check_steps(data)


def _random_request(rng: random.Random) -> dict:
    def money(high, places=2):
        return f"{rng.uniform(0, high):.{places}f}"

    method = rng.choice(["IN_US_DAP", "IN_US_DDP", "GB_GB_SELLER_VAT", "GB_GB_MARKETPLACE_VAT"])
    india = method.startswith("IN")
    body = {
        "sellingMethod": method, "price": f"{rng.uniform(0.01, 500):.{rng.choice([2, 2, 4])}f}",
        "productCost": money(5000 if india else 200), "marketplaceFeePercent": money(30),
        "paymentFeePercent": money(5), "returnRatePercent": rng.choice(["0", money(40)]),
    }
    converting = india
    if india:
        body |= {"freight": money(900), "freightCurrency": rng.choice(["INR", "USD"])}
        if method == "IN_US_DDP" or rng.random() < 0.5:
            body |= {"customsValue": money(300), "dutyRatePercent": money(60)}
            if rng.random() < 0.5:
                body["insurancePercent"] = money(3)
        optional = {"fulfilment": money(20), "insurance": money(5), "brokeragePerShipment": money(90),
                    "unitsPerShipment": rng.randint(1, 40)}
    else:
        body |= {"vatRatePercent": rng.choice(["20", "5", "0"]), "fulfilment": money(20)}
        optional = {"feeBase": rng.choice(["price_with_tax", "price_without_tax"])}
        if rng.random() < 0.4:
            converting = True
            body["homeCurrency"] = rng.choice(["INR", "USD", "EUR"])
    if converting:
        body |= {"exchangeRate": f"{rng.uniform(0.5, 130):.4f}",
                 "exchangeRateQuote": rng.choice(["source_per_target", "target_per_source"])}
        if rng.random() < 0.3:
            body["rateIncludesMargin"] = True
        else:
            body["fxFeePercent"] = money(5)
    optional |= {
        "otherCosts": money(50), "packaging": money(30), "marketplaceFeePerOrder": money(3),
        "paymentFeePerOrder": money(1), "unitsPerOrder": rng.randint(1, 5), "advertisingPerUnit": money(9),
        "advertisingPercent": money(20), "refundPercent": money(100), "feeRefundPercent": money(100),
        "returnShipping": money(15),
    }
    body |= {key: value for key, value in optional.items() if rng.random() < 0.5}
    return body


def test_the_steps_add_up_on_generated_requests(client):
    rng = random.Random(20261223)
    seen = set()
    for _ in range(2500):
        body = _random_request(rng)
        data = ok(client, body)
        check_steps(data)
        # Price without tax, minus every listed cost, is the profit.
        gap = D(data["result"]["priceWithoutTax"]) - sum(D(x["amount"]) for x in data["lines"]) - D(data["result"]["profit"])
        assert abs(gap) <= D("0.01") * (len(data["lines"]) + 2) / 2
        assert (gap != 0) <= data["result"]["roundedForDisplay"]
        # A cost is either a listed line or the buyer's: none disappears.
        costs = service.evaluate_full_costs(FullCostsRequest(**body))
        assert {x.key for x in costs.result.lines if x.counted} == {x["key"] for x in data["lines"]}
        seen |= {s["key"] for s in data["steps"]}
    assert seen >= {"sales_tax", "fee_base", "order_fee", "payment_order_fee", "fulfilment", "insurance", "brokerage",
                    "customs_duty", "fx_cost", "advertising", "returns", "rounding"}


def test_steps_that_do_not_reach_the_real_profit_fail_the_run():
    costs = service.evaluate_full_costs(FullCostsRequest(**DDP))
    wrong = replace(costs.result, expected_profit=costs.result.expected_profit + D("0.001"))
    with pytest.raises(service.ReconciliationError):
        service.build_steps(costs.inputs, wrong, costs.quick)


# ------------------------------------------------------------ the quick estimate
def test_no_rate_breaks_even_when_the_dollar_terms_cancel_out(client):
    """15 less a 4% fee and 14.40 freight is exactly 0. It used to answer 500."""
    answer = client.post(URL, json={**INDIA, "price": "15", "productCost": "200", "freight": "14.40", "freightCurrency": "USD",
                                    "marketplaceFeePercent": "4", "fxFeePercent": "0"})
    assert answer.status_code == 200, answer.text
    result = answer.json()["result"]
    assert (result["profit"], result["status"]) == ("-2.38", "LOSS")
    assert result["breakEvenRate"] == {"kind": "unreachable", "rate": None, "cushionPercent": None}


def test_the_quick_estimate_is_todays_studio(client):
    """The same seven inputs through the live Studio endpoint give the same profit."""
    studio = TestClient(real_app)
    rng = random.Random(7)
    for _ in range(300):
        product, other, shipping, price = (round(rng.uniform(1, high), 2) for high in (4000, 300, 20, 200))
        platform, payment, rate = round(rng.uniform(0, 30), 1), round(rng.uniform(0, 5), 1), round(rng.uniform(60, 120), 3)
        base = studio.post("/api/v1/studio/analysis", json={
            "sourceCurrency": "INR", "targetCurrency": "USD",
            "base": {"productCost": product, "otherFixedCosts": other, "shippingCost": shipping, "sellingPrice": price,
                     "platformFeePercent": platform, "paymentFeePercent": payment, "exchangeRate": rate},
        }).json()["scenarios"]["base"]
        costs = service.evaluate_full_costs(FullCostsRequest(**{
            **INDIA, "productCost": str(product), "otherCosts": str(other), "freight": str(shipping),
            "freightCurrency": "USD", "price": str(price), "marketplaceFeePercent": str(platform),
            "paymentFeePercent": str(payment), "exchangeRate": str(rate), "fxFeePercent": "0",
        }))
        assert costs.quick.net_profit_per_unit == pytest.approx(base["netProfit"], rel=1e-12, abs=1e-12 * price)
        # No missing cost, so both calculators agree and there is nothing to step through.
        assert [s.key for s in costs.steps if s.kind == "change" and s.key != "rounding"] == []


def test_the_uk_quick_estimate_is_the_engine_on_the_price_with_vat():
    quick = service.quick_estimate(service.to_inputs(FullCostsRequest(**UK)))
    assert quick == calculate_unit_economics(
        product_cost=40.0, shipping_cost=8.0, other_fixed_costs=0.0, selling_price=120.0,
        platform_fee_percent=10.0, payment_fee_percent=0.0)


# ------------------------------------------------------------ inputs
@pytest.mark.parametrize("body,field", [
    ({**INDIA, "vatRatePercent": "20"}, "vatRatePercent"),
    ({**INDIA, "homeCurrency": "GBP"}, "homeCurrency"),
    ({**INDIA, "feeBase": "price_without_tax"}, "feeBase"),
    ({**UK, "freight": "5"}, "freight"),
    ({**UK, "customsValue": "80"}, "customsValue"),
    ({**UK, "dutyRatePercent": "10"}, "dutyRatePercent"),
    ({**UK, "insurance": "1"}, "insurance"),
    ({**UK, "brokeragePerShipment": "1"}, "brokeragePerShipment"),
    ({**UK, "exchangeRate": "84"}, "exchangeRate"),
    ({**UK, "fxFeePercent": "2"}, "fxFeePercent"),
    ({**UK, "homeCurrency": "GBP", "exchangeRate": "84"}, "exchangeRate"),
])
def test_a_field_the_selling_method_does_not_use_is_refused(client, body, field):
    assert problems(client, body)[field] == "Not used for this way of selling"


@pytest.mark.parametrize("body,field", [
    *[(INDIA, f) for f in ("freight", "exchangeRate", "fxFeePercent", "returnRatePercent", "paymentFeePercent")],
    *[(DDP, f) for f in ("customsValue", "dutyRatePercent")],
    *[(UK, f) for f in ("vatRatePercent", "fulfilment", "productCost", "price")],
    *[(REQUESTS["10 UK payout to INR"], f) for f in ("exchangeRate", "fxFeePercent")],
])
def test_a_missing_main_field_is_never_taken_as_zero(client, body, field):
    assert field in problems(client, {k: v for k, v in body.items() if k != field})


@pytest.mark.parametrize("change,field", [
    ({"price": "0"}, "price"),
    ({"price": "-1"}, "price"),
    ({"price": "1,5"}, "price"),
    ({"price": 100}, "price"),  # numbers are decimal strings, never floats
    ({"price": "1e5"}, "price"),
    ({"price": "NaN"}, "price"),
    ({"price": "1.1234567"}, "price"),
    ({"productCost": "1000000000001"}, "productCost"),
    ({"marketplaceFeePercent": "100.01"}, "marketplaceFeePercent"),
    ({"fxFeePercent": "100"}, "fxFeePercent"),
    ({"exchangeRate": "0"}, "exchangeRate"),
    ({"unitsPerOrder": 0}, "unitsPerOrder"),
    ({"unitsPerOrder": 1.5}, "unitsPerOrder"),
    ({"unitsPerOrder": True}, "unitsPerOrder"),
    ({"freightCurrency": "GBP"}, "freightCurrency"),
    ({"insurancePercent": "1"}, "customsValue"),
    ({"returnRatePercent": "5", "recoveredValue": "20.01"}, "recoveredValue"),
    ({"rateIncludesMargin": True}, "fxFeePercent"),
    ({"rateEnteredOn": "2999-01-01"}, "rateEnteredOn"),
    ({"sellingMethod": "US_US"}, "sellingMethod"),
    ({"surprise": "1"}, "surprise"),
])
def test_invalid_input_names_the_field(client, change, field):
    found = problems(client, {**INDIA, **change})
    assert field in found and found[field]


def test_nothing_the_user_typed_comes_back_in_an_error(client):
    text = client.post(URL, json={**INDIA, "price": "secret-text"}).text
    assert "secret-text" not in text


def test_fees_of_100_percent_leave_no_break_even_price(client):
    data = ok(client, {**INDIA, "marketplaceFeePercent": "100"})
    assert data["result"]["breakEvenPrice"] == {"possible": False, "price": None, "exact": None}
    assert data["quickEstimate"]["breakEvenPrice"] is None
    assert "NO_BREAK_EVEN_PRICE" in [r["code"] for r in data["reasons"]]


def test_reasons(client):
    assert ok(client, REQUESTS["4 UK 5% returns"])["reasons"][0]["message"] == (
        "The quick estimate shows a profit of £60.00. With full costs it is a profit of £36.20, £23.80 less. "
        "Biggest thing it leaves out: VAT in the price, £20.00.")
    assert ok(client, REQUESTS["5 no new costs"])["reasons"][0]["code"] == "NO_MISSING_COSTS"
    assert ok(client, REQUESTS["6 loss"])["reasons"][-1]["message"] == (
        "You lose money at this price. You need at least $32.47 to break even.")


def test_return_assumptions_are_stated_with_the_values_used(client):
    assert ok(client, REQUESTS["4 UK 5% returns"])["assumptions"][3] == {"important": True, "text": (
        "Each return: a full refund, percentage fees returned to you, £8.00 return shipping, "
        "returned stock worth £20.00. Fees per order are not returned.")}


# ------------------------------------------------------------ rate date and limits
def test_the_run_date_accepts_today_in_india():
    late_utc = datetime(2026, 12, 23, 20, 0, tzinfo=timezone.utc)  # already the 24th in India
    assert service.run_date_for(date(2026, 12, 24), late_utc) == date(2026, 12, 24)
    assert service.run_date_for(date(2026, 12, 20), late_utc) == date(2026, 12, 23)
    assert service.run_date_for(date(2026, 12, 25), late_utc) == date(2026, 12, 23)  # refused as a future date
    assert service.run_date_for(None, late_utc) == date(2026, 12, 23)


def test_an_old_rate_warns(client):
    data = ok(client, {**INDIA, "rateEnteredOn": "2026-01-01"})
    assert [w["code"] for w in data["warnings"]] == ["RATE_ENTERED_OVER_5_DAYS_AGO"]
    assert (data["rateEnteredOn"], data["rateSource"]) == ("2026-01-01", "typed")


def test_it_shares_the_studio_rate_limit(client, monkeypatch):
    monkeypatch.setitem(STUDIO_RULES, "shared", (Rule("visitor", 2, MINUTE, "Slow down. {wait}"),))
    monkeypatch.delenv("MARGINX_PROXY_SECRET", raising=False)
    assert [client.post(URL, json=INDIA).status_code for _ in range(3)] == [200, 200, 429]
    assert client.get("/api/v1/safety/check").status_code == 429  # the same counter as Studio
    refused = client.post(URL, json=INDIA)
    assert refused.json()["retryAfterSeconds"] > 0 and refused.headers["retry-after"]


# ------------------------------------------------------------ found in review
def test_fees_of_exactly_100_percent_never_crash_the_break_even_price(client):
    """Rounding used to turn a flat profit line into a price around 1e57."""
    for tenths in range(1, 200):
        data = ok(client, {
            **REQUESTS["10 UK payout to INR"], "price": f"{tenths / 7:.2f}", "vatRatePercent": "5",
            "marketplaceFeePercent": "50", "paymentFeePercent": "50", "feeBase": "price_without_tax",
            "marketplaceFeePerOrder": f"0.{tenths % 9 + 1}",
        })
        assert data["result"]["breakEvenPrice"]["possible"] is False


def test_unknown_buyer_duty_is_not_shown_as_zero(client):
    def duty(**extra):
        return next(i for i in ok(client, {**INDIA, "customsValue": "80", **extra})["notYourCost"] if i["key"] == "customs_duty")
    assert duty(insurancePercent="1")["amount"] is None
    assert duty(dutyRatePercent="0")["amount"] == "0.00"


def test_exclusions_and_an_all_in_rate_are_stated(client):
    for body in REQUESTS.values():
        assert any(a["important"] and a["text"].startswith("Not included: income tax, storage fees") for a in ok(client, body)["assumptions"])
    assert any("already includes the provider's fee" in a["text"] for a in ok(client, REQUESTS["8 all-in rate"])["assumptions"])
    assert any("customs value you typed" in a["text"] for a in ok(client, DDP)["assumptions"])
    assert any("converted at the exchange rate" in a["text"] for a in ok(client, REQUESTS["10 UK payout to INR"])["assumptions"])


def test_a_missing_cost_under_a_cent_is_not_called_cancelled_out(client):
    reason = ok(client, {**INDIA, "fxFeePercent": "0.001"})["reasons"][0]
    assert reason["message"] == "What the quick estimate leaves out comes to less than $0.01 here."


# ------------------------------------------------------------ the comparison sentence
def first_reason(client, body):
    return ok(client, body)["reasons"][0]["message"]


def test_the_sentence_for_a_loss(client):
    assert first_reason(client, {**DDP, "price": "30.00"}) == (
        "The quick estimate shows a loss of $1.60. With full costs it is a loss of $10.13, $8.53 worse. "
        "Biggest thing it leaves out: import duty, $8.00.")
    # From a profit to a loss.
    assert first_reason(client, {**DDP, "price": "35.00"}).startswith(
        "The quick estimate shows a profit of $2.80. With full costs it is a loss of $5.82, $8.62 worse. ")


def test_the_sentence_when_every_order_comes_back(client):
    # A kept order loses money here, so getting the stock back is the better result.
    assert first_reason(client, {**UK, "vatRatePercent": "0", "returnRatePercent": "100", "recoveredValue": "40.00",
                                 "marketplaceFeePercent": "90"}).endswith(" better.")


def test_the_sentence_with_nothing_missing(client):
    same = "The quick estimate already covers everything you pay here."
    assert first_reason(client, {**INDIA, "fxFeePercent": "0"}) == same
    assert first_reason(client, {**UK, "vatRatePercent": "0"}) == same
    # Duty the buyer pays is not something the seller is missing.
    assert first_reason(client, {**INDIA, "fxFeePercent": "0", "customsValue": "80", "dutyRatePercent": "10"}) == same


def test_the_sentence_with_returns(client):
    # Returns are the biggest missing cost.
    assert first_reason(client, {**INDIA, "fxFeePercent": "0", "returnRatePercent": "5"}).endswith(
        " Biggest thing it leaves out: expected returns, $4.40.")
    # A sale that loses more when it is kept: returns make the result better, and nothing is called missing.
    better = ok(client, {**INDIA, "price": "10.00", "fxFeePercent": "0", "marketplaceFeePercent": "0",
                         "returnRatePercent": "50", "recoveredValue": "20.00"})
    assert better["reasons"][0]["message"] == (
        "The quick estimate shows a loss of $18.00. With full costs it is a loss of $13.00, $5.00 better.")


def test_important_assumptions_come_first_and_stay_short(client):
    for body in REQUESTS.values():
        flags = [a["important"] for a in ok(client, body)["assumptions"]]
        assert flags == sorted(flags, reverse=True)
        assert 2 <= sum(flags) <= 4 and not all(flags)
