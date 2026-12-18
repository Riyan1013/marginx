"""Exchange-rate direction: engine-derived direction facts and the grounding rule.

MarginX quotes the rate as source per target (INR per USD): a rising rate is a
weaker INR, a falling rate a stronger INR. A live Groq answer (2026-12-18) said
profit "remains positive until the exchange rate weakens to" the break-even
rate, which is backwards for the risk (profit is at risk when the rate falls).
Direction now comes only from facts built from engine output, and free-text
direction words next to the rate are rejected.
"""

import pytest

from finance.analyst.facts import build_facts
from finance.analyst.grounding import find_fx_direction_words, find_problems, render
from finance.analyst.providers.mock import MockProvider, reply
from finance.analyst.service import AnalystFailedError, explain
from finance.studio.sensitivity import analyse_sensitivity
from finance.studio.service import analyse_inputs, analyse_scenarios

from test_analyst import GOOD_ANSWER, demo_facts, request_model

FACTS = demo_facts()
DIRECTION_PROBLEM = "says in its own words which way the exchange rate or a currency moves"


def facts_for(**base_changes):
    request = request_model(base={**request_model().model_dump(by_alias=True)["base"], **base_changes})
    analysis = analyse_scenarios(
        base=request.base_inputs(), best_overrides=request.best_overrides(), worst_overrides=request.worst_overrides()
    )
    return build_facts(
        product_name=request.product_name,
        source_currency="INR",
        target_currency="USD",
        analysis=analysis,
        sensitivity=analyse_sensitivity(analysis.scenarios["base"].inputs),
    )


def text_of(text, facts=FACTS):
    return "".join(segment.text for segment in render(text, facts))


# ---------------------------------------------------------------- direction facts come from the engine


def test_direction_facts_for_the_demo_match_engine_runs():
    base = analyse_scenarios(
        base=request_model().base_inputs(), best_overrides=None, worst_overrides=None
    ).scenarios["base"]
    lower = analyse_inputs(base.inputs.__class__(**{**base.inputs.__dict__, "exchange_rate": 84 * 0.9}))
    higher = analyse_inputs(base.inputs.__class__(**{**base.inputs.__dict__, "exchange_rate": 84 * 1.1}))
    assert higher.net_profit > base.net_profit > lower.net_profit  # the engine: a higher INR/USD rate helps

    assert FACTS["fx.quote"].display == "INR per USD (a higher rate means a weaker INR, a lower rate a stronger INR)"
    assert FACTS["fx.direction"].display == (
        "profit rises when the INR per USD rate rises (a weaker INR) and falls when the rate falls (a stronger INR)"
    )
    assert FACTS["fx.lower_rate"].display == "75.60 INR per USD"
    assert FACTS["fx.lower_rate_profit"].value == pytest.approx(lower.net_profit)
    assert FACTS["fx.lower_rate_profit"].display == "$4.79"
    assert FACTS["fx.higher_rate"].display == "92.40 INR per USD"
    assert FACTS["fx.higher_rate_profit"].value == pytest.approx(higher.net_profit)
    assert FACTS["fx.higher_rate_profit"].display == "$8.40"


@pytest.mark.parametrize(
    ("key", "display"),
    [
        ("best", "if the exchange rate falls from 88.00 to 54.87 INR per USD (a stronger INR)"),
        ("base", "if the exchange rate falls from 84.00 to 60.89 INR per USD (a stronger INR)"),
        ("worst", "if the exchange rate falls from 80.00 to 74.69 INR per USD (a stronger INR)"),
    ],
)
def test_break_even_move_when_profitable_is_a_falling_rate(key, display):
    assert FACTS[f"{key}.break_even_move"].display == display


def test_break_even_move_when_losing_is_a_rising_rate():
    # A lower price at 84 INR/USD loses money; the engine's break-even rate lies above 84.
    facts = facts_for(sellingPrice=28)
    assert facts["base.status"].display == "loss-making"
    assert facts["base.fx_cushion"].value < 0
    assert facts["base.break_even_move"].display.startswith("if the exchange rate rises from 84.00 to ")
    assert facts["base.break_even_move"].display.endswith("INR per USD (a weaker INR)")
    rate = facts["base.break_even_rate"].value
    assert rate > 84
    assert facts["base.break_even_move"].display == f"if the exchange rate rises from 84.00 to {rate:,.2f} INR per USD (a weaker INR)"


def test_direction_without_source_costs_is_no_change():
    facts = facts_for(productCost=0, otherFixedCosts=0)
    assert facts["fx.direction"].display == "profit does not change with the exchange rate (no INR costs)"
    assert facts["fx.lower_rate_profit"].display == facts["fx.higher_rate_profit"].display
    assert "base.break_even_move" not in facts  # no break-even rate exists


def test_cushion_label_describes_the_rate_falling():
    assert FACTS["base.fx_cushion"].label.startswith("How far the INR per USD rate can fall in the Base scenario")


def test_direction_fact_ids_contain_no_digits():
    assert all(not any(char.isdigit() for char in fact_id) for fact_id in FACTS)


# ---------------------------------------------------------------- free-text direction is rejected


@pytest.mark.parametrize(
    "text",
    [
        # the live Groq wording, in placeholder form
        "Profit remains positive until the exchange rate weakens to {{best.break_even_rate}} in the best case.",
        # the other live Groq phrasings
        "If the rupee strengthens to {{best.break_even_rate}} the best case reaches break-even.",
        "The INR can strengthen by {{best.fx_cushion}} before profit reaches zero.",
        # wrong direction, both ways
        "If the exchange rate rises above {{base.break_even_rate}}, you start losing money.",
        "A stronger rupee helps your profit.",
        "A weaker INR hurts your margin.",
        "Profit falls when the INR per USD rate goes up.",
        # a movement word that disagrees with the fact it points at
        "At a higher rate of {{fx.lower_rate}}, profit is {{fx.lower_rate_profit}}.",
        "At {{fx.higher_rate}} profit falls to {{fx.higher_rate_profit}}.",
        "Profit stays positive until the exchange rate rises to {{base.break_even_rate}}.",
        # right direction, but the model's own words with no fact to agree with
        "A higher exchange rate improves profit.",
        "Profit increases as the dollar appreciates.",
        "The {{drivers.second.name}} dropping would cut profit.",  # a driver whose display is "exchange rate"
        "Below {{worst.break_even_rate}} profit drops to zero.",
        "Currency moves lower would hurt.",
    ],
)
def test_free_text_exchange_rate_direction_is_rejected(text):
    found = find_problems(text, FACTS, where="body")
    assert any(DIRECTION_PROBLEM in problem for problem in found), found


def test_live_groq_sentence_is_rejected_with_a_clear_message():
    found = find_problems(
        "Profit remains positive until the exchange rate weakens to {{best.break_even_rate}} in the best case.",
        FACTS,
        where="section 'Currency risk' body",
    )
    assert found == [
        "section 'Currency risk' body: says in its own words which way the exchange rate or a currency moves "
        "('weakens'); state direction only by citing {{fx.direction}} or a scenario's break_even_move fact"
    ]


def test_direction_words_in_titles_about_currency_are_rejected():
    assert find_problems("Weaker rupee helps", {}, where="title")
    assert find_problems("Currency risk", {}, where="title") == []


# ---------------------------------------------------------------- grounded direction is allowed


@pytest.mark.parametrize(
    "text",
    [
        "Base profit reaches zero {{base.break_even_move}}.",
        "In the worst case, profit reaches zero {{worst.break_even_move}}.",
        "For this product, {{fx.direction}}.",
        "At {{fx.lower_rate}} profit would be {{fx.lower_rate_profit}}; at {{fx.higher_rate}} it would be {{fx.higher_rate_profit}}.",
        "The rate is quoted as {{fx.quote}}.",
        "Your exchange rate cushion is {{base.fx_cushion}} before profit reaches zero.",
        "The break-even exchange rate is {{base.break_even_rate}}.",
        # movement words that agree with the engine values of the fact right after them
        "In the base case the rate can fall by {{base.fx_cushion}} before profit hits zero, "
        "in the best case by {{best.fx_cushion}}.",  # live Groq wording, correct
        "If the exchange rate falls below {{base.break_even_rate}}, you lose money.",
        "At a lower rate of {{fx.lower_rate}}, profit falls to {{fx.lower_rate_profit}}.",
        "At a higher exchange rate of {{fx.higher_rate}}, profit rises to {{fx.higher_rate_profit}}.",
        # movement words are fine in sentences that are not about the rate
        "Profit rises with the selling price.",
        "A higher platform fee rate lowers profit.",
        "Shipping costs are lower in the best case.",
        "Margins range from {{summary.margin_min}} to {{summary.margin_max}}.",
    ],
)
def test_grounded_direction_and_unrelated_movement_are_allowed(text):
    assert find_problems(text, FACTS, where="body") == []


def test_grounded_sentences_render_the_engine_direction():
    assert text_of("Base profit reaches zero {{base.break_even_move}}.") == (
        "Base profit reaches zero if the exchange rate falls from 84.00 to 60.89 INR per USD (a stronger INR)."
    )
    assert text_of("For this product, {{fx.direction}}.") == (
        "For this product, profit rises when the INR per USD rate rises (a weaker INR) "
        "and falls when the rate falls (a stronger INR)."
    )


def test_agreement_follows_the_engine_when_losing():
    """Losing at 84 INR/USD: break-even lies above, so only "rises to" it agrees."""
    facts = facts_for(sellingPrice=28)
    assert find_fx_direction_words("Profit reaches zero if the rate rises to {{base.break_even_rate}}.", facts) == []
    assert find_fx_direction_words("Profit reaches zero if the rate falls to {{base.break_even_rate}}.", facts) == ["falls"]
    # a negative cushion is not a distance the rate can fall
    assert find_fx_direction_words("The rate can fall by {{base.fx_cushion}}.", facts) == ["fall"]


def test_agreement_needs_the_fact_close_by_and_never_covers_currency_words():
    assert find_fx_direction_words("The rate can fall a long way over many months by {{base.fx_cushion}}.", FACTS) == ["fall"]
    assert find_fx_direction_words("The INR can strengthen by {{base.fx_cushion}}.", FACTS) == ["strengthen"]
    assert find_fx_direction_words("A weaker INR means {{fx.higher_rate}}.", FACTS) == ["weaker"]


def test_direction_check_is_sentence_scoped():
    text = "Profit rises with the selling price. The exchange rate is {{base.exchange_rate}}."
    assert find_fx_direction_words(text, FACTS) == []
    assert find_fx_direction_words("The exchange rate is {{base.exchange_rate}} and rising.", FACTS) == ["rising"]


# ---------------------------------------------------------------- service: prompt, retry, rejection


def test_prompt_explains_the_quote_convention_and_direction_facts():
    provider = MockProvider(reply(GOOD_ANSWER))
    explain(request_model(), providers=[provider])
    system = provider.calls[0]["system"]
    assert "so a higher rate means the first currency is weaker and a lower rate that it is stronger" in system
    assert "never assume which" in system
    assert 'never write that "the exchange rate weakens"' in system
    assert "{{fx.direction}}" in system and "break_even_move" in system
    facts_message = provider.calls[0]["turns"][0].text
    for fact_id in ("fx.quote", "fx.direction", "fx.lower_rate_profit", "fx.higher_rate_profit", "base.break_even_move"):
        assert f'"id": "{fact_id}"' in facts_message


def test_misleading_direction_gets_a_corrective_retry():
    bad = {
        "headline": "{{product.name}} is profitable in every scenario.",
        "sections": [
            {
                "title": "Currency risk",
                "body": "Profit remains positive until the exchange rate weakens to {{best.break_even_rate}}.",
            }
        ],
    }
    good = {
        "headline": "{{product.name}} is profitable in every scenario.",
        "sections": [{"title": "Currency risk", "body": "Best-case profit reaches zero {{best.break_even_move}}."}],
    }
    provider = MockProvider(reply(bad), reply(good))
    result = explain(request_model(), providers=[provider])
    assert result.attempts == 2
    correction = provider.calls[1]["turns"][2].text
    assert "('weakens')" in correction and "{{fx.direction}}" in correction
    body = "".join(segment.text for segment in result.sections[0].body)
    assert body == "Best-case profit reaches zero if the exchange rate falls from 88.00 to 54.87 INR per USD (a stronger INR)."


def test_repeated_direction_errors_never_reach_the_user():
    bad = {"headline": "A stronger rupee helps you.", "sections": [{"title": "Currency", "body": "Fine."}]}
    with pytest.raises(AnalystFailedError, match="did not come from the engine"):
        explain(request_model(), providers=[MockProvider(reply(bad), reply(bad))])
