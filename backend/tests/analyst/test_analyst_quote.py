"""AI Analyst facts when the exchange rate is quoted target-per-source, small
rates, and money in currencies without minor units."""

import pytest

from finance.analyst.facts import build_facts, format_money, format_rate
from finance.analyst.grounding import find_fx_direction_words
from finance.analyst.providers.mock import MockProvider, reply
from finance.analyst.service import explain
from finance.studio.schemas import StudioAnalysisRequest
from finance.studio.sensitivity import analyse_sensitivity
from finance.studio.service import analyse_scenarios

from test_analyst import GOOD_ANSWER

USA_TO_INDIA = {
    "productName": "Linen shirt",
    "sourceCurrency": "USD",
    "targetCurrency": "INR",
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


def facts_for(quote: str, rate: float):
    request = StudioAnalysisRequest.model_validate(
        {**USA_TO_INDIA, "exchangeRateQuote": quote, "base": {**USA_TO_INDIA["base"], "exchangeRate": rate}}
    )
    analysis = analyse_scenarios(
        base=request.base_inputs(), best_overrides=None, worst_overrides=None, quote=request.exchange_rate_quote
    )
    sensitivity = analyse_sensitivity(analysis.scenarios["base"].inputs, quote=request.exchange_rate_quote)
    return build_facts(
        product_name="Linen shirt", source_currency="USD", target_currency="INR", analysis=analysis, sensitivity=sensitivity
    )


TPS = facts_for("target_per_source", 84)


def test_rates_are_written_in_the_quote_the_user_typed():
    assert TPS["base.exchange_rate"].display == "84.00 INR per USD"
    assert TPS["base.break_even_rate"].display == "142.05 INR per USD"  # 3054 / 21.5
    assert TPS["fx.quote"].display == "INR per USD (a higher rate means a weaker INR, a lower rate a stronger INR)"
    assert TPS["fx.lower_rate"].display == "75.60 INR per USD"
    assert TPS["fx.higher_rate"].display == "92.40 INR per USD"


def test_direction_follows_the_engine_in_target_per_source():
    # USD costs: more INR per USD makes them dearer, so profit falls as the rate rises
    assert TPS["fx.direction"].display == (
        "profit falls when the INR per USD rate rises (a weaker INR) and rises when the rate falls (a stronger INR)"
    )
    assert TPS["fx.higher_rate_profit"].value < TPS["base.net_profit"].value < TPS["fx.lower_rate_profit"].value
    assert TPS["base.break_even_move"].display == "if the exchange rate rises from 84.00 to 142.05 INR per USD (a weaker INR)"


def test_cushion_describes_the_rate_rising():
    cushion = TPS["base.fx_cushion"]
    assert cushion.display == "69.1%"
    assert cushion.direction == "up"
    assert "INR per USD rate can rise" in cushion.label and "would have to fall" in cushion.label


def test_grounding_accepts_words_that_agree_with_the_cushion_direction():
    agreeing = "The INR per USD rate can rise by {{base.fx_cushion}} before Base profit reaches zero."
    assert find_fx_direction_words(agreeing, TPS) == []
    contradicting = "The INR per USD rate can fall by {{base.fx_cushion}} before Base profit reaches zero."
    assert find_fx_direction_words(contradicting, TPS) == ["fall"]


def test_small_rates_keep_four_significant_digits():
    spt = facts_for("source_per_target", 1 / 84)
    assert spt["base.exchange_rate"].display == "0.01190 USD per INR"
    assert spt["base.break_even_rate"].display == "0.007040 USD per INR"  # 21.5 / 3054
    assert spt["fx.lower_rate"].display == "0.01071 USD per INR"
    assert spt["fx.higher_rate"].display == "0.01310 USD per INR"
    assert spt["base.break_even_move"].display == "if the exchange rate falls from 0.01190 to 0.007040 USD per INR (a stronger USD)"
    assert spt["base.net_profit"].display == TPS["base.net_profit"].display == "₹1,248.00"


@pytest.mark.parametrize(
    ("rate", "text"),
    [(84, "84.00"), (1234.5, "1,234.50"), (1, "1.00"), (0.5, "0.5000"), (0.011904, "0.01190"), (0.00012345, "0.0001235")],
)
def test_format_rate(rate, text):
    assert format_rate(rate, "A", "B") == f"{text} A per B"


def test_money_uses_the_currency_minor_units():
    assert format_money(1234.5, "JPY") == "¥1,235"
    assert format_money(-0.4, "JPY") == "¥0"
    assert format_money(1234.5, "INR") == "₹1,234.50"


def test_explain_passes_the_quote_through():
    provider = MockProvider(reply(GOOD_ANSWER))
    request = StudioAnalysisRequest.model_validate({**USA_TO_INDIA, "exchangeRateQuote": "target_per_source"})
    explain(request, providers=[provider])
    message = provider.calls[0]["turns"][0].text
    assert "142.05 INR per USD" in message and "Route: costs in USD, sold in INR." in message
