"""HTTP-level tests for POST /api/v1/studio/analysis.

These use the real ``main.app`` so they also cover router registration and the
shared safe RequestValidationError handler (which strips ``input`` and ``ctx``;
without it a NaN/Infinity input would break JSON serialization of the 422).
"""

import copy
import json

import pytest
from fastapi.testclient import TestClient

from main import app

ENDPOINT = "/api/v1/studio/analysis"

PAYLOAD = {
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


def payload(**changes):
    body = copy.deepcopy(PAYLOAD)
    body.update(changes)
    return body


def with_base(**base_changes):
    body = copy.deepcopy(PAYLOAD)
    body["base"].update(base_changes)
    return body


def post_raw(body: dict, replacements: dict[str, str] | None = None):
    """POST ``body`` as raw JSON, optionally swapping placeholder strings for
    literals ``json.dumps`` cannot emit (1e400)."""
    text = json.dumps(body)
    for placeholder, literal in (replacements or {}).items():
        text = text.replace(json.dumps(placeholder), literal)
    return client.post(ENDPOINT, content=text, headers={"content-type": "application/json"})


# --------------------------------------------------------------------------
# Happy path
# --------------------------------------------------------------------------

def test_demo_payload_returns_the_golden_figures():
    response = client.post(ENDPOINT, json=PAYLOAD)

    assert response.status_code == 200
    body = response.json()
    assert body["productName"] == "Handmade Leather Wallet"
    assert body["sourceCurrency"] == "INR"
    assert body["targetCurrency"] == "USD"
    assert set(body["scenarios"]) == {"best", "base", "worst"}

    expected = {
        "best": (10.292545, 27.0856, 25.9054),
        "base": (6.778857, 18.8302, 28.0342),
        "worst": (1.333, 4.0394, 31.4336),
    }
    for key, (net, margin, break_even) in expected.items():
        scenario = body["scenarios"][key]
        assert scenario["key"] == key
        assert scenario["netProfit"] == pytest.approx(net, abs=1e-5)
        assert scenario["profitMarginPercent"] == pytest.approx(margin, abs=1e-3)
        assert scenario["breakEven"]["sellingPrice"]["possible"] is True
        assert scenario["breakEven"]["sellingPrice"]["price"] == pytest.approx(
            break_even, abs=1e-3
        )
        assert scenario["status"] == "PROFITABLE"

    assert body["summary"]["profitableCount"] == 3
    assert body["summary"]["worstCaseStatus"] == "PROFITABLE"
    assert body["summary"]["marginRangePercent"]["min"] == pytest.approx(4.0394, abs=1e-3)
    assert body["summary"]["marginRangePercent"]["max"] == pytest.approx(27.0856, abs=1e-3)


def test_response_shape_for_the_base_scenario():
    base = client.post(ENDPOINT, json=PAYLOAD).json()["scenarios"]["base"]

    assert set(base) == {
        "key", "inputs", "changedFields", "converted", "revenue", "costBreakdown",
        "totalCosts", "netProfit", "profitMarginPercent", "status", "breakEven",
    }
    assert base["inputs"] == PAYLOAD["base"]
    assert base["changedFields"] == []
    assert base["converted"]["productCost"] == pytest.approx(1400 / 84)
    assert base["revenue"] == 36
    assert [line["key"] for line in base["costBreakdown"]] == [
        "productCost", "otherFixedCosts", "shipping", "platformFee", "paymentFee",
    ]
    assert set(base["costBreakdown"][0]) == {"key", "label", "amount", "sharePercent"}
    assert base["costBreakdown"][0]["label"] == "Product cost"
    fx = base["breakEven"]["exchangeRate"]
    assert fx["kind"] == "rate"
    assert fx["rate"] == pytest.approx(60.8865, abs=1e-3)
    assert fx["cushionPercent"] == pytest.approx(27.5161, abs=1e-2)


def test_changed_fields_are_camel_case_and_only_the_overrides():
    scenarios = client.post(ENDPOINT, json=PAYLOAD).json()["scenarios"]
    assert scenarios["best"]["changedFields"] == ["shippingCost", "sellingPrice", "exchangeRate"]
    assert scenarios["worst"]["inputs"]["productCost"] == 1400  # inherited


def test_optional_parts_may_be_omitted_or_null():
    body = payload()
    del body["productName"]
    body["best"] = None
    del body["worst"]

    response = client.post(ENDPOINT, json=body)

    assert response.status_code == 200
    data = response.json()
    assert "productName" not in data  # null fields are omitted, not sent as null
    base_net = data["scenarios"]["base"]["netProfit"]
    assert data["scenarios"]["best"]["netProfit"] == base_net
    assert data["scenarios"]["worst"]["changedFields"] == []


def test_null_values_inside_an_override_inherit():
    body = payload(best={"sellingPrice": None, "shippingCost": 5})
    scenarios = client.post(ENDPOINT, json=body).json()["scenarios"]
    assert scenarios["best"]["inputs"]["sellingPrice"] == 36
    assert scenarios["best"]["changedFields"] == ["shippingCost"]


def test_loss_scenario_status_and_summary():
    body = payload(worst={"sellingPrice": 20})
    data = client.post(ENDPOINT, json=body).json()

    worst = data["scenarios"]["worst"]
    assert worst["status"] == "LOSS"
    assert worst["netProfit"] < 0
    assert worst["breakEven"]["exchangeRate"]["cushionPercent"] < 0
    assert data["summary"]["profitableCount"] == 2
    assert data["summary"]["worstCaseStatus"] == "LOSS"


def test_break_even_edge_cases_use_the_contract_shapes():
    # fees of 100% or more: no break-even price, FX unreachable
    fees = client.post(
        ENDPOINT, json=with_base(platformFeePercent=90, paymentFeePercent=10)
    ).json()["scenarios"]["base"]["breakEven"]
    assert fees["sellingPrice"]["possible"] is False
    assert "price" not in fees["sellingPrice"]
    assert "100%" in fees["sellingPrice"]["reason"]
    assert fees["exchangeRate"] == {"kind": "unreachable"}

    # no source-currency costs: FX break-even does not apply
    no_source = client.post(
        ENDPOINT, json=with_base(productCost=0, otherFixedCosts=0)
    ).json()["scenarios"]["base"]["breakEven"]
    assert no_source["exchangeRate"] == {"kind": "not_applicable"}
    assert no_source["sellingPrice"]["possible"] is True
    assert "reason" not in no_source["sellingPrice"]


def test_identical_requests_give_identical_responses():
    first = client.post(ENDPOINT, json=PAYLOAD)
    second = client.post(ENDPOINT, json=PAYLOAD)
    assert first.content == second.content


def test_integers_and_floats_are_both_accepted():
    body = with_base(productCost=1400.0, shippingCost=6.0, exchangeRate=84.0)
    assert client.post(ENDPOINT, json=body).status_code == 200


# --------------------------------------------------------------------------
# Registration and coexistence with the legacy endpoint
# --------------------------------------------------------------------------

def test_endpoint_is_registered_in_openapi():
    assert ENDPOINT in client.get("/openapi.json").json()["paths"]


def test_legacy_unit_economics_endpoint_is_unchanged():
    response = client.post(
        "/api/v1/unit-economics",
        json={
            "productCost": 30, "shippingCost": 5, "otherFixedCosts": 2.5,
            "sellingPrice": 100, "platformFeePercent": 12.5, "paymentFeePercent": 25,
        },
    )
    assert response.status_code == 200
    assert response.json()["netProfitPerUnit"] == 25.0


# --------------------------------------------------------------------------
# Validation (422, same {"detail": [{type, loc, msg}]} shape as the rest of the API)
# --------------------------------------------------------------------------

def assert_rejected(response, loc):
    assert response.status_code == 422, response.text
    detail = response.json()["detail"]
    assert isinstance(detail, list) and detail
    for item in detail:
        assert "input" not in item and "ctx" not in item
        assert set(item) >= {"type", "loc", "msg"}
    assert any(item["loc"] == loc for item in detail), detail


@pytest.mark.parametrize(
    "field",
    ["productCost", "otherFixedCosts", "shippingCost", "sellingPrice",
     "platformFeePercent", "paymentFeePercent", "exchangeRate"],
)
def test_every_base_field_is_required(field):
    body = copy.deepcopy(PAYLOAD)
    del body["base"][field]
    assert_rejected(client.post(ENDPOINT, json=body), ["body", "base", field])


@pytest.mark.parametrize("missing", ["base", "sourceCurrency", "targetCurrency"])
def test_top_level_required_fields(missing):
    body = copy.deepcopy(PAYLOAD)
    del body[missing]
    assert_rejected(client.post(ENDPOINT, json=body), ["body", missing])


@pytest.mark.parametrize(
    "field, value",
    [
        ("productCost", -1),
        ("otherFixedCosts", -0.01),
        ("shippingCost", -5),
        ("sellingPrice", 0),
        ("sellingPrice", -10),
        ("platformFeePercent", -1),
        ("platformFeePercent", 100.5),
        ("paymentFeePercent", 101),
        ("exchangeRate", 0),
        ("exchangeRate", -84),
        ("productCost", 1e13),
        ("exchangeRate", 1e8),
    ],
)
def test_out_of_range_base_values_are_rejected(field, value):
    assert_rejected(client.post(ENDPOINT, json=with_base(**{field: value})), ["body", "base", field])


@pytest.mark.parametrize("value", [True, False, "84", "abc", [84], {"v": 84}])
def test_non_numbers_are_rejected(value):
    assert_rejected(
        client.post(ENDPOINT, json=with_base(exchangeRate=value)),
        ["body", "base", "exchangeRate"],
    )


def test_null_is_not_allowed_for_a_base_field():
    assert_rejected(
        client.post(ENDPOINT, json=with_base(sellingPrice=None)),
        ["body", "base", "sellingPrice"],
    )


@pytest.mark.parametrize("literal", ["NaN", "Infinity", "-Infinity", "1e400"])
def test_non_finite_numbers_are_rejected_without_breaking_the_response(literal):
    response = post_raw(with_base(exchangeRate="__X__"), {"__X__": literal})
    assert_rejected(response, ["body", "base", "exchangeRate"])


def test_override_errors_point_at_the_override_field():
    assert_rejected(
        client.post(ENDPOINT, json=payload(worst={"exchangeRate": 0})),
        ["body", "worst", "exchangeRate"],
    )
    assert_rejected(
        client.post(ENDPOINT, json=payload(best={"sellingPrice": -3})),
        ["body", "best", "sellingPrice"],
    )
    assert_rejected(
        client.post(ENDPOINT, json=payload(best={"sellingPrice": "38"})),
        ["body", "best", "sellingPrice"],
    )


def test_unknown_fields_are_rejected():
    assert_rejected(
        client.post(ENDPOINT, json=payload(taxRate=5)), ["body", "taxRate"]
    )
    assert_rejected(
        client.post(ENDPOINT, json=payload(best={"taxRate": 5})), ["body", "best", "taxRate"]
    )
    body = copy.deepcopy(PAYLOAD)
    body["base"]["taxRate"] = 5
    assert_rejected(client.post(ENDPOINT, json=body), ["body", "base", "taxRate"])


@pytest.mark.parametrize("code", ["inr", "IN", "INRR", "I1R", "", " INR"])
def test_bad_currency_codes_are_rejected(code):
    assert_rejected(
        client.post(ENDPOINT, json=payload(sourceCurrency=code)), ["body", "sourceCurrency"]
    )


def test_source_and_target_currency_must_differ():
    assert_rejected(
        client.post(ENDPOINT, json=payload(targetCurrency="INR")), ["body", "targetCurrency"]
    )


def test_product_name_length_limit():
    assert client.post(ENDPOINT, json=payload(productName="x" * 120)).status_code == 200
    assert_rejected(
        client.post(ENDPOINT, json=payload(productName="x" * 121)), ["body", "productName"]
    )


def test_malformed_json_is_a_422_not_a_500():
    response = client.post(
        ENDPOINT, content="{not json", headers={"content-type": "application/json"}
    )
    assert response.status_code == 422


def test_all_problems_are_reported_together():
    body = with_base(sellingPrice=0, exchangeRate=-1, productCost=-5)
    response = client.post(ENDPOINT, json=body)
    locs = [item["loc"] for item in response.json()["detail"]]
    assert ["body", "base", "sellingPrice"] in locs
    assert ["body", "base", "exchangeRate"] in locs
    assert ["body", "base", "productCost"] in locs
