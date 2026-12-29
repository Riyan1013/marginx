"""Etsy's fees through the API, with the four examples worked out by hand. The rate provider is a fake."""

from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal as D

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from finance.calc.costmodel import vocab
from finance.fullcosts.feepresets import include_fee_presets, service
from finance.fullcosts.feepresets.schemas import EtsyFeesRequest
from finance.rates import service as rates
from finance.rates.provider import RateProviderError
from finance.safety.limits import GROUPS
from main import app

FEES = "/api/v1/fee-presets/etsy"
AD = "/api/v1/fee-presets/etsy/offsite-ad"
EVALUATE = "/api/v1/cost-model/evaluate"
FIELDS = ("marketplaceFeePercent", "marketplaceFeePerOrder", "paymentFeePercent", "paymentFeePerOrder")

INDIA = {
    "sellingMethod": "IN_US_DAP", "price": "100", "productCost": "1680", "freight": "672",
    "exchangeRate": "84", "fxFeePercent": "3", "returnRatePercent": "0",
}
UK = {
    "sellingMethod": "GB_GB_SELLER_VAT", "price": "120", "vatRatePercent": "20", "productCost": "40",
    "fulfilment": "8", "returnRatePercent": "0",
}


class Fake:
    """1 GBP = 1.25 USD for 28 Dec 2026, or no answer."""

    def __init__(self):
        self.down = False
        self.calls: list[tuple[str, str]] = []
        self.now = datetime(2026, 12, 29, 9, 0, tzinfo=timezone.utc)

    def fetch(self, base, quote, today):
        self.calls.append((base, quote))
        if self.down:
            raise RateProviderError("down", down=True)
        return D("1.25"), date(2026, 12, 28)


@pytest.fixture
def provider(monkeypatch):
    fake = Fake()
    monkeypatch.setattr(rates, "BOOK", rates.RateBook(fetch=fake.fetch, clock=lambda: fake.now))
    return fake


@pytest.fixture
def client(provider):
    return TestClient(app)


def fees(client, costs, **asked):
    body = {"sellingMethod": costs["sellingMethod"], "price": costs["price"], **asked}
    if "exchangeRate" in costs:
        body["exchangeRate"] = costs["exchangeRate"]
    if "unitsPerOrder" in costs:
        body["unitsPerOrder"] = costs["unitsPerOrder"]
    response = client.post(FEES, json=body)
    assert response.status_code == 200, response.text
    return response.json()


def filled(client, costs, **asked):
    """The request the form sends once Etsy's fees are in it."""
    answer = fees(client, costs, **asked)
    return {**costs, **{name: answer["fees"][name]["value"] for name in FIELDS}}


def profit(client, costs):
    response = client.post(EVALUATE, json=costs)
    assert response.status_code == 200, response.text
    return response.json()["result"]


def ad(client, costs, **asked):
    response = client.post(AD, json={"costs": costs, **asked})
    assert response.status_code == 200, response.text
    return response.json()


# ------------------------------------------------------------ the hand examples
def test_india_fills_four_fields_in_usd(client, provider):
    answer = fees(client, INDIA)
    assert {name: answer["fees"][name]["value"] for name in FIELDS} == {
        "marketplaceFeePercent": "6.55", "marketplaceFeePerOrder": "0.2",
        "paymentFeePercent": "5", "paymentFeePerOrder": "0.297619"}
    assert provider.calls == []  # the typed rate is used, never a reference rate
    result = profit(client, filled(client, INDIA))
    assert result["profit"] == "57.31"
    assert result["homeProfit"] == "4814.36"
    assert result["breakEvenPrice"]["price"] == "33.20"


def test_uk_fills_four_fields_in_gbp(client, provider):
    answer = fees(client, UK)
    assert {name: answer["fees"][name]["value"] for name in FIELDS} == {
        "marketplaceFeePercent": "6.98", "marketplaceFeePerOrder": "0.16",
        "paymentFeePercent": "4", "paymentFeePerOrder": "0.2"}
    assert provider.calls == [("GBP", "USD")]
    assert "1 GBP = 1.25 USD, the reference rate for 28 Dec 2026" in answer["fees"]["marketplaceFeePerOrder"]["detail"]
    result = profit(client, filled(client, UK))
    assert (result["profit"], result["breakEvenPrice"]["price"]) == ("38.46", "66.84")


@pytest.mark.parametrize(("costs", "expected"), [(INDIA, "42.76"), (UK, "20.46")])
def test_offsite_ads_at_15_percent(client, costs, expected):
    # Chosen: part of the marketplace fee.
    assert profit(client, filled(client, costs, offsiteAds="15"))["profit"] == expected
    # Not chosen: the extra line says the same.
    line = ad(client, filled(client, costs))
    assert (line["profit"], line["status"], line["adPercent"], line["notes"]) == (expected, "PROFITABLE", "15", [])


def test_offsite_ads_at_12_percent(client):
    answer = fees(client, INDIA, offsiteAds="12")
    assert answer["fees"]["marketplaceFeePercent"]["value"] == "18.55"
    assert "+ 12% Offsite Ads" in answer["fees"]["marketplaceFeePercent"]["detail"]


# ------------------------------------------------------------ several units per order
def test_the_listing_fee_is_charged_for_every_unit(client):
    three = {**INDIA, "unitsPerOrder": 3}
    assert fees(client, three)["fees"]["marketplaceFeePerOrder"]["value"] == "0.6"
    # 0.20 listing fee for each unit; the 25 INR shared by three: 0.198413 x 0.97 more than one unit's 57.3138.
    assert profit(client, filled(client, three))["profit"] == "57.51"


# ------------------------------------------------------------ the 100 USD cap
def test_a_1000_usd_order_pays_100_and_not_150(client):
    big = {**INDIA, "price": "1000"}
    answer = fees(client, big, offsiteAds="15")
    assert answer["fees"]["marketplaceFeePercent"]["value"] == "16.55"  # 6.55 + 100 of 1000
    assert "held at 100 USD per order" in answer["fees"]["marketplaceFeePercent"]["detail"]
    # 1000 - 65.5 - 100 - 50 - 0.2 - 0.297619 = 784.002381; less 3%, less 28 of costs.
    expected = "732.48"
    capped = filled(client, big, offsiteAds="15")
    shown = profit(client, capped)
    assert shown["profit"] == expected
    line = ad(client, filled(client, big))
    assert line["profit"] == expected
    assert line["notes"] == ["Etsy's cap applies: 100 USD per order, not 15%."]
    # The break-even price is below the cap, so the full 15% counts there: the one on the
    # screen (10% at every price) is too low, and the answer gives the right one.
    real = profit(client, filled(client, INDIA, offsiteAds="15"))["breakEvenPrice"]["price"]
    assert D(real) > D(shown["breakEvenPrice"]["price"])
    (note,) = ad(client, capped, offsiteAds="15")["notes"]
    assert f"is ${real}" in note and "too low" in note


def test_the_cap_is_per_order_and_not_per_unit(client):
    five = {**INDIA, "price": "200", "unitsPerOrder": 5}  # one order of 1,000 USD
    assert fees(client, five, offsiteAds="15")["fees"]["marketplaceFeePercent"]["value"] == "16.55"
    at_five = ad(client, filled(client, five))
    # 200 - 13.1 - 20 - 10 - 0.2 - 0.059524 = 156.640476; less 3%, less 28.
    assert at_five["profit"] == "123.94"


@pytest.mark.parametrize(("price", "capped"), [("666.66", False), ("666.67", True)])
def test_where_the_cap_starts_in_usd(client, price, capped):
    detail = fees(client, {**INDIA, "price": price}, offsiteAds="15")["fees"]["marketplaceFeePercent"]["detail"]
    assert ("held at" in detail) is capped


@pytest.mark.parametrize(("price", "capped"), [("533.33", False), ("533.34", True)])
def test_the_cap_is_converted_to_gbp(client, price, capped):
    # 100 USD at 1.25 is 80 GBP, and 80 is 15% of 533.33.
    line = ad(client, filled(client, {**UK, "price": price}))
    assert bool(line["notes"]) is capped


def test_a_break_even_price_above_the_cap_is_called_unreliable(client):
    dear = {**INDIA, "price": "500", "productCost": "84000"}  # 1,000 USD of product: break-even is above 666.67
    costs = filled(client, dear, offsiteAds="15")
    (note,) = ad(client, costs, offsiteAds="15")["notes"]
    assert "not reliable" in note and "$666.67" in note


def test_equal_break_even_prices_are_not_called_too_low(client):
    just = filled(client, {**INDIA, "price": "666.67"}, offsiteAds="15")
    assert ad(client, just, offsiteAds="15")["notes"] == []


def test_ads_chosen_with_fees_on_the_price_without_vat(client):
    costs = {**filled(client, {**UK, "price": "1000"}, offsiteAds="15"), "feeBase": "price_without_tax"}
    (note,) = ad(client, costs, offsiteAds="15")["notes"]
    assert "counts less than Etsy takes" in note


def test_the_cap_with_returns(client):
    # The ad fee comes back on a returned order, so only 95 of 100 orders pay it: 100 x 0.97 x 0.95 = 92.15.
    big = {**filled(client, {**INDIA, "price": "1000"}), "returnRatePercent": "5"}
    assert D(profit(client, big)["profit"]) - D(ad(client, big)["profit"]) == D("92.15")


def test_a_small_order_with_ads_has_nothing_to_warn_about(client):
    assert ad(client, filled(client, INDIA, offsiteAds="15"), offsiteAds="15")["notes"] == []


def test_the_ad_fee_is_on_the_price_with_vat_whatever_the_fee_base(client):
    with_vat = filled(client, UK)
    without = {**with_vat, "feeBase": "price_without_tax"}
    fee = D(profit(client, without)["profit"]) - D(ad(client, without)["profit"])
    assert fee == D("18.00")  # 15% of 120, not of 100


def test_returns_say_what_is_assumed_about_the_ad_fee(client):
    (note,) = ad(client, {**filled(client, INDIA), "returnRatePercent": "5"})["notes"]
    assert "do not say whether it is given back" in note


# ------------------------------------------------------------ tax on the fees
def test_tax_raises_every_fee(client):
    answer = fees(client, UK, taxOnFeesPercent="20")["fees"]
    assert [answer[name]["value"] for name in FIELDS] == ["8.376", "0.192", "4.8", "0.24"]
    assert all("with 20% tax" in answer[name]["detail"] for name in FIELDS)
    assert profit(client, filled(client, UK, taxOnFeesPercent="20"))["profit"] == "35.76"
    # And the ad fee: 120 x 15% x 1.2 = 21.60 less.
    line = ad(client, filled(client, UK, taxOnFeesPercent="20"), taxOnFeesPercent="20")
    assert line["profit"] == "14.16"


# ------------------------------------------------------------ no exchange rate
def test_uk_without_a_reference_rate_asks_and_never_guesses(client, provider):
    provider.down = True
    answer = fees(client, UK)
    assert answer["rateUnavailable"] is True
    listing = answer["fees"]["marketplaceFeePerOrder"]
    assert listing["value"] is None
    assert "Type Etsy's 0.20 USD listing fee in GBP" in listing["detail"]
    assert answer["fees"]["paymentFeePerOrder"]["value"] == "0.2"  # already in GBP
    line = ad(client, {**filled(client, UK), "marketplaceFeePerOrder": "0.16"})
    assert line["profit"] == "20.46"
    assert "no USD rate" in line["notes"][0]
    chosen = {**filled(client, UK, offsiteAds="15"), "marketplaceFeePerOrder": "0.16"}
    assert "the break-even price can be wrong" in ad(client, chosen, offsiteAds="15")["notes"][0]


def test_an_earlier_reference_rate_is_named_as_one(client, provider):
    fees(client, UK)
    provider.down = True
    provider.now = datetime(2026, 12, 29, 12, 0, tzinfo=timezone.utc)
    detail = fees(client, UK)["fees"]["marketplaceFeePerOrder"]["detail"]
    assert "28 Dec 2026 (a newer one could not be loaded)" in detail


def test_india_without_a_rate_leaves_only_the_inr_fee_open(client):
    answer = client.post(FEES, json={"sellingMethod": "IN_US_DDP"}).json()
    assert answer["fees"]["paymentFeePerOrder"]["value"] is None
    assert "Enter the exchange rate" in answer["fees"]["paymentFeePerOrder"]["detail"]
    assert answer["fees"]["marketplaceFeePerOrder"]["value"] == "0.2"
    assert answer["rateUnavailable"] is False


# ------------------------------------------------------------ words, dates and sources
def test_india_names_the_other_payment_fee(client):
    detail = fees(client, INDIA)["fees"]["paymentFeePercent"]["detail"]
    assert "5% + 25 INR" in detail and "3% + 10 INR" in detail and "your own Etsy account" in detail
    assert "3%" not in fees(client, UK)["fees"]["paymentFeePercent"]["detail"]


def test_sources_and_check_date(client):
    india, uk = fees(client, INDIA), fees(client, UK)
    assert india["checkedOn"] == uk["checkedOn"] == "2026-12-29"
    titles = {source["title"]: source["pageDate"] for source in india["sources"]}
    assert titles["Etsy Fees & Payments Policy"] == "2026-10-05"
    assert titles["Etsy India: Etsy Payments"] is None
    assert "Etsy India: Etsy Payments" not in {source["title"] for source in uk["sources"]}
    assert "Etsy Help: VAT on physical items" in {source["title"] for source in uk["sources"]}


@pytest.mark.parametrize(("today", "old"), [
    (date(2026, 12, 29), False), (date(2027, 2, 27), False), (date(2027, 2, 28), True)])
def test_a_check_older_than_60_days_is_called_old(today, old):
    answer = service.etsy_fees(EtsyFeesRequest(sellingMethod="IN_US_DAP"), today=today)
    assert answer.check_is_old is old
    assert bool(answer.warnings) is old
    if old:
        assert "61 days ago, on 29 Dec 2026" in answer.warnings[0]


def test_etsy_does_not_handle_uk_vat(client):
    answer = fees(client, {**UK, "sellingMethod": "GB_GB_MARKETPLACE_VAT"})
    assert "Etsy does not handle the VAT" in answer["warnings"][0]
    assert fees(client, UK)["warnings"] == []


# ------------------------------------------------------------ the routes
def test_nothing_is_suggested_for_conversion_or_returns(client):
    assert set(fees(client, INDIA)["fees"]) == set(FIELDS)


@pytest.mark.parametrize("body", [
    {}, {"sellingMethod": "US_US"}, {"sellingMethod": "IN_US_DAP", "offsiteAds": "10"},
    {"sellingMethod": "IN_US_DAP", "exchangeRate": "0"}, {"sellingMethod": "IN_US_DAP", "taxOnFeesPercent": "101"},
    {"sellingMethod": "IN_US_DAP", "unitsPerOrder": 0}, {"sellingMethod": "IN_US_DAP", "price": 100},
    {"sellingMethod": "IN_US_DAP", "shop": "x"},
])
def test_wrong_requests_are_refused(client, body):
    assert client.post(FEES, json=body).status_code == 422


def test_wrong_costs_are_refused(client):
    answer = client.post(AD, json={"costs": {**INDIA, "marketplaceFeePercent": "1", "paymentFeePercent": "1", "vatRatePercent": "20"}})
    assert answer.status_code == 422
    assert answer.json()["detail"][0]["loc"] == ["body", "costs", "vatRatePercent"]


def test_the_routes_share_the_studio_limit_and_the_switch(monkeypatch):
    assert GROUPS[("POST", FEES)] == GROUPS[("POST", AD)] == "studio"
    monkeypatch.setattr(vocab, "COST_MODEL_ENABLED", False)
    empty = FastAPI()
    assert include_fee_presets(empty) is False
    assert not any("fee-presets" in path for path in empty.openapi()["paths"])
