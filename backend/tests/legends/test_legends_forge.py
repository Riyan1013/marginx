"""Market Legends end to end: engine adapter, stress case, approved cases, API.

Every product sells at 100 USD with 10% total fees (platform 7% + payment 3%)
and INR costs at "1 USD = 80 INR" (source_per_target, r = 80), unless stated.
Studio's convention: product and other costs in INR (the cost currency),
shipping/freight and the price in USD (the selling currency).

Stress case: freight x 1.5 and USD 5% weaker, so r = 80 x 0.95 = 76.
Expected values are the plain arithmetic below, never taken from the engine.
"""

import copy

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from finance.legends import config as legends_config
from finance.legends import include_legends
from finance.legends.adapter import stressed_rate
from main import app

client = TestClient(app)
URL = "/api/v1/legends/forge"


def body(*, freight, other_usd, confirmed=True, **extra):
    """A forge request where 'other costs' (product + other fixed) total other_usd at r = 80."""
    other_inr = other_usd * 80
    request = {
        "productName": "Test product",
        "destination": "United States",
        "sourceCurrency": "INR",
        "targetCurrency": "USD",
        "exchangeRateQuote": "source_per_target",
        "inputs": {
            "productCost": other_inr * 0.75,
            "otherFixedCosts": other_inr * 0.25,
            "shippingCost": freight,
            "sellingPrice": 100,
            "platformFeePercent": 7,
            "paymentFeePercent": 3,
            "exchangeRate": 80,
        },
        "figuresConfirmed": confirmed,
    }
    request.update(extra)
    return request


def forge(payload):
    response = client.post(URL, json=payload)
    assert response.status_code == 200, response.text
    return response.json()


def stressed_margin(freight, other_usd):
    """(price - stressed costs) / price x 100, with freight x 1.5 and r 80 -> 76."""
    costs = freight * 1.5 + other_usd * 80 / 76 + 10
    return (100 - costs) / 100 * 100


def score(base, stressed, freight):
    clamp = lambda x: min(1.0, max(0.0, x))  # noqa: E731
    return 43.75 * clamp(stressed / 15) + 37.5 * clamp(base / 25) + 18.75 * clamp((35 - freight) / 25)


# --------------------------------------------------------------- the three approved cases

def test_case_1_high_freight_scores_uncommon():
    # Base: 45 + 20 + 10 = 75 -> 25%. Stressed: 67.5 + 1600/76 + 10 = 98.5526 -> 1.447%.
    data = forge(body(freight=45, other_usd=20))
    card = data["card"]
    assert card["unitMarginPercent"] == pytest.approx(25)
    assert card["stressedMarginPercent"] == pytest.approx(stressed_margin(45, 20))
    assert card["stressedMarginPercent"] == pytest.approx(1.45, abs=0.005)
    assert card["freightSharePercent"] == pytest.approx(45)
    assert data["rawScore"] == pytest.approx(score(25, stressed_margin(45, 20), 45))
    assert card["score"] == 41.7
    assert card["tier"] == "uncommon"
    assert data["limits"] == []  # Uncommon through the score, not a cap


def test_case_2_low_freight_scores_epic():
    # Base: 6 + 67 + 10 = 83 -> 17%. Stressed: 9 + 5360/76 + 10 = 89.5263 -> 10.474%.
    data = forge(body(freight=6, other_usd=67))
    card = data["card"]
    assert card["unitMarginPercent"] == pytest.approx(17)
    assert card["stressedMarginPercent"] == pytest.approx(stressed_margin(6, 67))
    assert card["stressedMarginPercent"] == pytest.approx(10.47, abs=0.005)
    assert card["freightSharePercent"] == pytest.approx(6)
    assert card["score"] == 74.8
    assert card["tier"] == "epic"
    assert data["limits"] == []


def test_case_3_stress_loss_shows_its_reason():
    # Base: 50 + 15 + 10 = 75 -> 25%. Stressed: 75 + 1200/76 + 10 = 100.789 -> -0.789%.
    data = forge(body(freight=50, other_usd=15))
    card = data["card"]
    assert card["unitMarginPercent"] == pytest.approx(25)
    assert card["stressedMarginPercent"] == pytest.approx(stressed_margin(50, 15))
    assert card["stressedMarginPercent"] == pytest.approx(-0.79, abs=0.005)
    assert card["score"] == 37.5
    assert card["tier"] == "uncommon"
    assert data["stress"]["result"]["status"] == "LOSS"
    assert [(h["key"], h["capTier"], h["lowered"]) for h in data["limits"]] == [
        ("stress_loss", "uncommon", False)
    ]
    message = "It makes a loss under stress, so the card can be Uncommon at most."
    assert data["limits"][0]["message"] == message
    assert message in data["tierReasons"]


# --------------------------------------------------------------- stress case

def test_stressed_rate_weakens_the_selling_currency_in_both_quotes():
    assert stressed_rate(80, "source_per_target", 5) == pytest.approx(76)
    # 1 INR = 0.0125 USD; a weaker USD means each INR costs more USD.
    assert stressed_rate(0.0125, "target_per_source", 5) == pytest.approx(0.0125 / 0.95)


def test_the_same_product_in_either_quote_gives_the_same_card():
    per_target = forge(body(freight=6, other_usd=67))
    per_source_body = body(freight=6, other_usd=67, exchangeRateQuote="target_per_source")
    per_source_body["inputs"]["exchangeRate"] = 1 / 80
    per_source = forge(per_source_body)
    for key in ("unitMarginPercent", "stressedMarginPercent", "freightSharePercent", "score", "tier"):
        assert per_source["card"][key] == pytest.approx(per_target["card"][key])


def test_stress_details_are_reported():
    data = forge(body(freight=6, other_usd=67))
    stress = data["stress"]
    assert stress["freightIncreasePercent"] == 50
    assert stress["currencyShockApplied"] is True
    assert stress["sellingCurrencyWeakenPercent"] == 5
    assert stress["result"]["shippingCost"] == pytest.approx(9)
    assert stress["result"]["exchangeRate"] == pytest.approx(76)
    assert data["base"]["exchangeRate"] == 80
    assert stress["message"].startswith("Stress test: freight up 50% and USD 5% weaker against INR.")


def test_same_currency_skips_the_currency_shock_and_says_so():
    # USD costs sold in USD: 15 + 5 + 45 + 10 = 75 -> 25%. Stressed: freight only,
    # 15 + 5 + 67.5 + 10 = 97.5 -> 2.5%. Score 43.75 x 2.5/15 + 37.5 + 0 = 44.79 -> 44.8.
    payload = body(freight=45, other_usd=20, sourceCurrency="USD")
    payload["inputs"].update(productCost=15, otherFixedCosts=5, exchangeRate=1)
    data = forge(payload)
    assert data["stress"]["currencyShockApplied"] is False
    assert data["stress"]["result"]["exchangeRate"] == 1
    assert data["card"]["stressedMarginPercent"] == pytest.approx(2.5)
    assert data["card"]["score"] == 44.8
    assert "Both prices are in USD, so the currency shock was skipped." in data["stress"]["message"]


def test_same_currency_requires_a_rate_of_one():
    payload = body(freight=45, other_usd=20, sourceCurrency="USD")
    response = client.post(URL, json=payload)  # rate still 80
    assert response.status_code == 422
    assert "exchangeRate must be 1" in response.text


# --------------------------------------------------------------- estimates and limits

def test_unconfirmed_figures_cap_an_epic_card_at_rare():
    data = forge(body(freight=6, other_usd=67, confirmed=False))
    assert data["estimated"] is True
    assert data["scoreTier"] == "epic"
    assert data["card"]["score"] == 74.8
    assert data["card"]["tier"] == "rare"
    assert data["card"]["tierLabel"] == "Rare"
    assert data["limits"] == [
        {
            "key": "estimated",
            "capTier": "rare",
            "capLabel": "Rare",
            "lowered": True,
            "message": "The figures are not confirmed as real, so the card is capped at Rare (the score alone gave Epic).",
        }
    ]


def test_confirmation_defaults_to_unticked():
    payload = body(freight=6, other_usd=67)
    del payload["figuresConfirmed"]
    data = forge(payload)
    assert data["figuresConfirmed"] is False
    assert data["card"]["tier"] == "rare"


def test_demo_figures_always_count_as_estimated():
    data = forge(body(freight=6, other_usd=67, confirmed=True, inputSource="demo"))
    assert data["estimated"] is True
    assert data["card"]["tier"] == "rare"
    assert data["limits"][0]["message"].startswith("Demo figures always count as estimated")


def test_base_loss_makes_an_unstable_card():
    # 30 + 80 + 10 = 120 -> -20%. Score: 0 + 0 + 18.75 x 5/25 = 3.75 -> 3.8 (Common), then Unstable.
    data = forge(body(freight=30, other_usd=80))
    assert data["base"]["status"] == "LOSS"
    assert data["card"]["unitMarginPercent"] == pytest.approx(-20)
    assert data["card"]["score"] == 3.8
    assert data["card"]["tier"] == "unstable"
    assert data["card"]["tierLabel"] == "Unstable"
    assert data["limits"][0]["key"] == "base_loss"
    assert data["tierReasons"][-2] == "It loses money on each unit before any stress, so the card is Unstable."


# --------------------------------------------------------------- matches Studio

def test_margins_match_scenario_studio():
    payload = body(freight=6, other_usd=67)
    studio = client.post(
        "/api/v1/studio/analysis",
        json={
            "sourceCurrency": "INR",
            "targetCurrency": "USD",
            "exchangeRateQuote": "source_per_target",
            "base": payload["inputs"],
            "worst": {"shippingCost": 9, "exchangeRate": 76},
        },
    ).json()
    card = forge(payload)["card"]
    assert card["unitMarginPercent"] == studio["scenarios"]["base"]["profitMarginPercent"]
    assert card["stressedMarginPercent"] == studio["scenarios"]["worst"]["profitMarginPercent"]


# --------------------------------------------------------------- the server calculates results itself

@pytest.mark.parametrize(
    "smuggled",
    [
        {"score": 99},
        {"tier": "legendary"},
        {"card": {"tier": "legendary"}},
        {"unitMarginPercent": 50},
        {"stressedMarginPercent": 40},
    ],
)
def test_results_sent_by_the_browser_are_rejected(smuggled):
    response = client.post(URL, json=body(freight=6, other_usd=67) | smuggled)
    assert response.status_code == 422


def test_results_inside_inputs_are_rejected():
    payload = body(freight=6, other_usd=67)
    payload["inputs"]["profitMarginPercent"] = 50
    assert client.post(URL, json=payload).status_code == 422


@pytest.mark.parametrize(
    ("path", "value"),
    [
        (("inputs", "sellingPrice"), "100"),
        (("inputs", "shippingCost"), True),
        (("inputs", "sellingPrice"), 0),
        (("inputs", "platformFeePercent"), 101),
        (("figuresConfirmed",), "true"),
        (("productName",), "   "),
        (("destination",), ""),
        (("sourceCurrency",), "XYZ"),
        (("inputSource",), "wallet"),
    ],
)
def test_invalid_inputs_are_rejected(path, value):
    payload = copy.deepcopy(body(freight=6, other_usd=67))
    target = payload
    for key in path[:-1]:
        target = target[key]
    target[path[-1]] = value
    assert client.post(URL, json=payload).status_code == 422


def test_card_block_holds_exactly_what_the_card_shows():
    data = forge(body(freight=6, other_usd=67, productName="  Silk Scarf  ", destination="United Kingdom"))
    assert set(data["card"]) == {
        "productName",
        "destination",
        "tier",
        "tierLabel",
        "score",
        "unitMarginPercent",
        "stressedMarginPercent",
        "freightSharePercent",
    }
    assert data["card"]["productName"] == "Silk Scarf"
    assert data["rulesVersion"] == "v1"
    assert [part["key"] for part in data["scoreParts"]] == ["stressed_margin", "base_margin", "freight_share"]
    assert sum(part["points"] for part in data["scoreParts"]) == pytest.approx(data["rawScore"])


def test_forging_is_deterministic():
    payload = body(freight=6, other_usd=67)
    assert forge(payload) == forge(payload)


# --------------------------------------------------------------- on/off switch

def test_switch_off_registers_no_routes(monkeypatch):
    monkeypatch.setattr(legends_config, "LEGENDS_ENABLED", False)
    fresh = FastAPI()
    assert include_legends(fresh) is False
    assert TestClient(fresh).post(URL, json=body(freight=6, other_usd=67)).status_code == 404


def test_switch_on_registers_the_forge_route():
    fresh = FastAPI()
    assert include_legends(fresh) is True
    assert TestClient(fresh).post(URL, json=body(freight=6, other_usd=67)).status_code == 200
