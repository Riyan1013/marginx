"""Grounding regression tests: numbers written as words, plus the digit rules.

Found in a live Groq test (2026-12-18): "All three scenarios are profitable"
passed the digit-only check. The check now rejects number words too, while
keeping ordinary prose and correctly grounded explanations valid.
"""

import pytest

from finance.analyst.grounding import find_number_words, find_problems, render
from finance.analyst.providers.mock import MockProvider, reply
from finance.analyst.service import explain

from test_analyst import GOOD_ANSWER, demo_facts, request_model

FACTS = demo_facts()


def problems(text, where="body"):
    return find_problems(text, FACTS, where=where)


# ---------------------------------------------------------------- invalid: number words


@pytest.mark.parametrize(
    ("text", "word"),
    [
        # counts
        ("All three scenarios are profitable.", "three"),
        ("Two of the costs dominate.", "two"),
        ("You sell one hundred units a month.", "one"),
        ("There are a dozen fees to watch.", "dozen"),
        ("Twenty-five units break even.", "twenty"),
        ("Profit holds in THREE cases.", "THREE"),
        # percentages
        ("Fees take about twelve percent of the price.", "twelve"),
        ("Fees take a few percent of the price.", "percent"),
        ("The margin is a few per cent.", "per cent"),
        ("Margin fell by a few percentage points.", "percentage points"),
        ("Spreads widened by many basis points.", "basis points"),
        ("Margins stay in single digits.", "single digits"),
        ("You keep a double-digit margin.", "double-digit"),
        # currency amounts and scales
        ("Profit is about seven dollars a unit.", "seven"),
        ("Costs run to a few thousand rupees.", "thousand"),
        ("Revenue could reach millions.", "millions"),
        ("Product cost is roughly a lakh.", "lakh"),
        ("Annual sales reach several crore.", "crore"),
        # fractions, multipliers, comparisons
        ("Product cost is about half of total costs.", "half"),
        ("Fees are a quarter of the price.", "quarter"),
        ("Shipping takes a third of profit.", "a third"),
        ("The best case earns twice as much.", "twice"),
        ("Profit could double with a better rate.", "double"),
        ("Profit tripled in the best case.", "tripled"),
        ("Exposure is tenfold higher.", "tenfold"),
        ("Risk is two-fold.", "two-fold"),
        # ordinals beyond the three ranked drivers
        ("Shipping is the fourth biggest driver.", "fourth"),
        ("Payment fee ranks seventh.", "seventh"),
        # zero outside break-even phrasing
        ("Shipping costs nothing: zero dollars.", "zero"),
        ("There is zero risk here.", "zero"),
        # Roman numerals
        ("Scenario III is the weakest.", "III"),
    ],
)
def test_number_words_are_rejected(text, word):
    found = problems(text)
    assert any("number written as a word" in problem for problem in found), found
    assert word.lower() in found[-1].lower() or word in find_number_words(text)


def test_number_words_are_rejected_next_to_valid_placeholders():
    text = "{{product.name}} earns {{base.net_profit}}, about twice the {{worst.net_profit}}."
    found = problems(text)
    assert len(found) == 1 and "'twice'" in found[0]


@pytest.mark.parametrize("title", ["Top three risks", "Two things to watch", "Half the story", "Phase II"])
def test_number_words_are_rejected_in_titles(title):
    assert any("number written as a word" in p for p in find_problems(title, {}, where="title"))


def test_problem_message_lists_each_word_once():
    found = problems("Three costs, three fees and twenty risks.")
    assert found == [
        "body: contains a number written as a word ('three', 'twenty'); use a fact placeholder or rephrase without a quantity"
    ]


def test_live_groq_answer_that_slipped_through_is_now_rejected():
    """The exact sentence from the live fallback test, in its placeholder form."""
    body = (
        "All three scenarios are profitable, with profit margins ranging from "
        "{{summary.margin_min}} up to {{summary.margin_max}}."
    )
    found = problems(body, where="section 'Result Overview' body")
    assert found == [
        "section 'Result Overview' body: contains a number written as a word ('three'); "
        "use a fact placeholder or rephrase without a quantity"
    ]


# ---------------------------------------------------------------- invalid: digits (unchanged protection)


@pytest.mark.parametrize(
    "text",
    [
        "Profit is $6.78 per unit.",
        "Margin of 18.8% is healthy.",
        "Since 2024 rates have moved.",
        "Step 1: check fees.",
        "Profit is {{base.net_profit}}, about 7 dollars.",
        "Costs are ½ of revenue.",  # vulgar fraction
        "Growth was 10² times.",  # superscript
        "Scenario Ⅲ is weakest.",  # Roman numeral character
        "Costs are ٣ times higher.",  # Arabic-Indic digit
        "Profit is ３ dollars.",  # full-width digit
    ],
)
def test_numeric_characters_are_rejected(text):
    assert any("number written directly" in problem for problem in problems(text))


def test_digits_and_words_are_both_reported():
    found = problems("Top 3 risks and twenty fees")
    assert len(found) == 2
    assert "number written directly ('3')" in found[0]
    assert "number written as a word ('twenty')" in found[1]


def test_unknown_placeholders_are_still_rejected_with_number_words():
    found = problems("{{base.revenue_growth}} is three times higher")
    assert "unknown fact" in found[0] and "'three'" in found[1]


# ---------------------------------------------------------------- valid prose


@pytest.mark.parametrize(
    "text",
    [
        # ranks of the three driver facts
        "The first driver is {{drivers.first.name}}, the second is {{drivers.second.name}}.",
        "The third driver, {{drivers.third.name}}, matters less.",
        "The third biggest driver is {{drivers.third.name}}.",
        # zero in break-even phrasing
        "Profit reaches zero at {{base.break_even_rate}}.",
        "Worst-case profit reaches zero {{worst.break_even_move}}.",
        "Profit would go below zero past {{base.break_even_rate}}.",
        "At {{base.break_even_price}} you make zero profit.",
        # one as an idiom, not a quantity
        "It costs {{base.total_costs}} to sell one unit.",
        "The product cost is one of the largest costs.",
        "No one cost dominates the others.",
        "Other fixed costs are a one-off expense converted at {{base.exchange_rate}}.",
        # words containing number substrings
        "Money is often tight; the content of this weight is honest.",
        "Someone, anyone or everyone can see none of the risk is hidden.",
        "Attention to tension at the phone shop.",
        # neutral words that sound numeric but state no quantity
        "This is the single most important conclusion.",
        "Fees are charged as a percentage of the price.",
        "Both fees scale with the price; most risk comes from the rate.",
        "Several costs are fixed and a few move with the exchange rate.",
        "In every scenario the outcome is {{best.status}}.",
        # Roman-looking words and single letters
        "I would watch the rate. Vivid, mix, civic and Dixon are fine.",
    ],
)
def test_ordinary_prose_is_allowed(text):
    assert problems(text) == []


def test_fact_displays_with_digits_are_not_checked():
    """Facts are substituted after validation, so engine digits always pass."""
    text = "{{summary.profitable_count}} scenarios are profitable."
    assert problems(text) == []
    rendered = "".join(segment.text for segment in render(text, FACTS))
    assert rendered == "3 of 3 scenarios are profitable."


def test_existing_good_answer_still_passes():
    assert problems(GOOD_ANSWER["headline"], "headline") == []
    for section in GOOD_ANSWER["sections"]:
        assert find_problems(section["title"], {}, where="title") == []
        assert problems(section["body"]) == []


# ---------------------------------------------------------------- service: retry and rejection


def test_number_word_answer_gets_a_corrective_retry():
    bad = {
        "headline": "{{product.name}} is profitable in all three scenarios.",
        "sections": [{"title": "Result", "body": "Profit is {{base.net_profit}}."}],
    }
    provider = MockProvider(reply(bad), reply(GOOD_ANSWER))
    result = explain(request_model(), providers=[provider])
    assert result.attempts == 2
    correction = provider.calls[1]["turns"][2].text
    assert "number written as a word ('three')" in correction
    assert "no digits or number words" in correction


def test_number_words_in_every_answer_fail_cleanly():
    from finance.analyst.service import AnalystFailedError

    bad = {"headline": "Profit is about twice the worst case.", "sections": [{"title": "Result", "body": "Fine."}]}
    with pytest.raises(AnalystFailedError, match="did not come from the engine"):
        explain(request_model(), providers=[MockProvider(reply(bad), reply(bad))])


def test_prompt_states_the_number_word_rule():
    provider = MockProvider(reply(GOOD_ANSWER))
    explain(request_model(), providers=[provider])
    system = provider.calls[0]["system"]
    assert "Numbers written as words are not allowed" in system
    assert '"first", "second" and "third" as driver ranks' in system
