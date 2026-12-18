"""The grounding check: the AI's text may cite numbers ONLY through fact placeholders.

A placeholder is ``{{fact.id}}``. After removing valid placeholders, the text
must contain no number of its own, in any form:

* no numeric character at all: ASCII digits, other scripts' digits, fractions
  such as "½", superscripts, Roman-numeral characters (any Unicode category N);
* no number words: cardinals ("three", "twenty", "hundred", "lakh"), ordinals
  from "fourth" up, fractions and multipliers ("half", "quarter", "twice",
  "double", "tenfold"), "percent" / "per cent" / "percentage point" / "basis
  point", "single-digit" style phrases, and multi-letter Roman numerals.

A few idioms are not quantities and are allowed (removed before the scan):
"first", "second", "third" as ranks (the driver facts are ranked that way),
"zero" in break-even phrasing ("profit reaches zero", "below zero", "zero
profit"), and "one" in "one unit", "one of", "no one", "one another",
"one-off", "one-time". Unknown placeholders and stray braces are rejected too.

EXCHANGE-RATE DIRECTION. In any sentence about the exchange rate or a
currency (it mentions one, or cites an exchange-rate fact), the text may not
say in its own words which way anything moves: no "rises", "falls", "higher",
"lower", "weakens", "strengthens", "increases", "drops" and the like. The
direction comes only from engine-derived facts ({{fx.direction}},
{{<scenario>.break_even_move}}), so a sentence like "profit stays positive
until the exchange rate weakens to ..." cannot reach the user. One narrow
exception: a rate-movement word ("falls", "lower", "rises", "higher", ...)
directly before an exchange-rate fact (at most four words between) passes when
it agrees with the direction the engine values give that fact: "the rate can
fall by {{base.fx_cushion}}" (a positive cushion), "a lower rate of
{{fx.lower_rate}}", "falls below {{base.break_even_rate}}" (break-even below
the current rate). A disagreeing word is rejected. Currency words ("weaker",
"strengthens") are never excepted: they do not say which currency is meant.

Passing text is rendered into segments whose numeric parts come verbatim from
the fact catalogue. This check guarantees that every quantity the user reads
was produced by the engine; it does not judge whether qualitative prose (for
example "profitable in every scenario") is true, and a direction claim in a
sentence that names neither the rate nor a currency ("if it falls") is outside
the sentence-level check; the prompt forbids it.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass

from .facts import Fact

__all__ = ["PLACEHOLDER", "Segment", "find_fx_direction_words", "find_number_words", "find_problems", "render"]

PLACEHOLDER = re.compile(r"\{\{\s*([a-z_]+(?:\.[a-z_]+)+)\s*\}\}")

_UNITS = (
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen "
    "sixteen seventeen eighteen nineteen"
).split()
_TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split()
_SCALES = "hundred thousand million billion trillion dozen lakh crore".split()
_CARDINALS = _UNITS + _TENS + [f"{word}s" for word in _SCALES] + _SCALES
_ORDINALS = (
    "fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth "
    "sixteenth seventeenth eighteenth nineteenth twentieth thirtieth fortieth fiftieth sixtieth "
    "seventieth eightieth ninetieth hundredth thousandth millionth billionth"
).split()
_FRACTIONS_AND_MULTIPLES = (
    "half halves halve halved halving quarter quarters thirds twice thrice "
    "double doubles doubled doubling triple triples tripled tripling "
    "quadruple quadruples quadrupled percent percents pct"
).split()

_WORDS = _CARDINALS + _ORDINALS + _FRACTIONS_AND_MULTIPLES
_FOLD_STEMS = _UNITS[1:] + _TENS + ["hundred", "thousand", "many"]

_NUMBER_WORD = re.compile(
    # Phrases first, so a message names the whole phrase ("two-fold", not "two").
    r"\b(?:" + "|".join(_FOLD_STEMS) + r")-?fold\b"  # tenfold, two-fold
    + r"|\b(?:single|double|triple)[-\s]digits?\b"
    + r"|\bper\s*cent\b"
    + r"|\b(?:percentage|basis)\s+points?\b"
    + r"|\bbps\b"
    + r"|\ba\s+third\b"  # the fraction; "the third driver" (a rank) is allowed
    + r"|\b(?:"
    + "|".join(sorted(_WORDS, key=len, reverse=True))
    + r")\b",
    re.IGNORECASE,
)
# Multi-letter Roman numerals, upper case only ("I" and "V" alone are words/letters).
_ROMAN = re.compile(r"\b(?:II|III|IV|VI|VII|VIII|IX|XI|XII|XV|XX|XXX|XL|XC|CD|CM)\b")

# Idioms that contain a number word but state no quantity. Removed before the scan.
_ALLOWED = re.compile(
    r"\b(?:reach(?:es|ed|ing)?|hit(?:s|ting)?|to|below|above|at|under|over|than|near)\s+zero\b"
    r"|\bzero\s+(?:net\s+)?profit\b"
    r"|\bno\s+one\b"
    r"|\bone\s+(?:unit|of|another)\b"
    r"|\bone-(?:off|time)\b",
    re.IGNORECASE,
)


# Exchange-rate direction: facts about the rate, words that name it, and the
# movement words that may not appear next to it.
_FX_FACT_ID = re.compile(r"^fx\.|\.(?:exchange_rate|break_even_rate|break_even_move|fx_cushion)$")
_FX_TERM = re.compile(
    r"\b(?:exchange[-\s]rates?|fx|forex|currenc(?:y|ies)|rupees?|dollars?|euros?|pounds?|yen|yuan)\b"
    r"|(?<!fee )\brates?\b",  # "the rate", "break-even rate"; not "platform fee rate"
    re.IGNORECASE,
)
_CURRENCY_CODE = re.compile(r"\b[A-Z]{3}\b")
_DIRECTION_WORD = re.compile(
    r"\b(?:weaken(?:s|ed|ing)?|weaker|weakest|strengthen(?:s|ed|ing)?|stronger|strongest"
    r"|apprecia\w*|deprecia\w*|devalu\w*|revalu\w*"
    r"|rise|rises|rising|risen|rose|fall|falls|falling|fallen|fell"
    r"|increas\w*|decreas\w*|drop|drops|dropped|dropping|climb\w*|declin\w*"
    r"|higher|lower|(?:go|goes|went|gone|going|move|moves|moved|moving)\s+(?:up|down))\b",
    re.IGNORECASE,
)
_RATE_UP = re.compile(
    r"(?:rise|rises|rising|risen|rose|increas\w*|climb\w*|higher|(?:go|goes|went|gone|going|move|moves|moved|moving)\s+up)",
    re.IGNORECASE,
)
_RATE_DOWN = re.compile(
    r"(?:fall|falls|falling|fallen|fell|drop|drops|dropped|dropping|decreas\w*|declin\w*|lower"
    r"|(?:go|goes|went|gone|going|move|moves|moved|moving)\s+down)",
    re.IGNORECASE,
)
_FACT_MARK = " \u27e8fact\u27e9 "
_FX_MARKER = "\u27e8fx:"
# The exchange-rate fact a movement word points at: up to four plain words, then the fact.
_NEXT_FX_FACT = re.compile(r"(?:\s+(?!\u27e8)\S+){0,4}?\s+\u27e8fx:(\d+)\u27e9")
_SENTENCE_END = re.compile(r"[.!?;\n]+")


@dataclass(frozen=True)
class Segment:
    type: str  # "text" | "fact"
    text: str  # literal text, or the fact's display value
    fact_id: str | None = None
    label: str | None = None


def _numeric_snippet(text: str) -> str | None:
    """The first whitespace-separated token containing a numeric character, if any."""
    for token in text.split():
        if any(unicodedata.category(char).startswith("N") for char in token):
            return token
    return None


def find_number_words(text: str) -> list[str]:
    """Number words in ``text`` (placeholders already removed), after allowed idioms."""
    cleaned = _ALLOWED.sub(" ", text)
    found = [match.group(0) for match in _NUMBER_WORD.finditer(cleaned)]
    found += [match.group(0) for match in _ROMAN.finditer(cleaned)]
    return found


def _is_fx_fact(fact_id: str, facts: Mapping[str, Fact]) -> bool:
    fact = facts.get(fact_id)
    return bool(_FX_FACT_ID.search(fact_id)) or (fact is not None and fact.display.lower() == "exchange rate")


def _attested_direction(fact_id: str, facts: Mapping[str, Fact]) -> str | None:
    """"up" / "down": the direction the engine values give this fact, if it has one."""
    fact = facts.get(fact_id)
    if fact is None or fact.value is None:
        return None
    if fact_id == "fx.lower_rate":
        return "down"
    if fact_id == "fx.higher_rate":
        return "up"
    if fact_id in ("fx.lower_rate_profit", "fx.higher_rate_profit"):
        base = facts.get("base.net_profit")
        if base is None or base.value is None or fact.value == base.value:
            return None
        return "up" if fact.value > base.value else "down"
    scenario, _, name = fact_id.partition(".")
    if name == "fx_cushion":  # how far the rate can move against the seller; only meaningful when positive
        return (fact.direction or "down") if fact.value > 0 else None
    if name == "break_even_rate":
        current = facts.get(f"{scenario}.exchange_rate")
        if current is None or current.value is None or current.value == fact.value:
            return None
        return "down" if current.value > fact.value else "up"
    return None


def _agrees_with_next_fact(word: str, rest: str, fx_ids: list[str], facts: Mapping[str, Fact]) -> bool:
    nearest = _NEXT_FX_FACT.match(rest)
    if nearest is None:
        return False
    direction = _attested_direction(fx_ids[int(nearest.group(1))], facts)
    pattern = {"up": _RATE_UP, "down": _RATE_DOWN}.get(direction or "")
    return pattern is not None and pattern.fullmatch(word) is not None


def find_fx_direction_words(text: str, facts: Mapping[str, Fact]) -> list[str]:
    """Movement words in sentences about the exchange rate or a currency, except
    rate-movement words that agree with the exchange-rate fact right after them."""
    fx_ids: list[str] = []

    def mark(match: re.Match[str]) -> str:
        if not _is_fx_fact(match.group(1), facts):
            return _FACT_MARK
        fx_ids.append(match.group(1))
        return f" {_FX_MARKER}{len(fx_ids) - 1}\u27e9 "

    marked = PLACEHOLDER.sub(mark, text)
    found: list[str] = []
    for sentence in _SENTENCE_END.split(marked):
        if _FX_MARKER in sentence or _FX_TERM.search(sentence) or _CURRENCY_CODE.search(sentence):
            for match in _DIRECTION_WORD.finditer(sentence):
                word = " ".join(match.group(0).split())
                if not _agrees_with_next_fact(word, sentence[match.end():], fx_ids, facts):
                    found.append(match.group(0))
    return found


def find_problems(text: str, facts: Mapping[str, Fact], *, where: str) -> list[str]:
    """Why ``text`` is not grounded (empty list if it is)."""
    problems = [
        f"{where}: unknown fact {{{{{fact_id}}}}}"
        for fact_id in PLACEHOLDER.findall(text)
        if fact_id not in facts
    ]
    remainder = PLACEHOLDER.sub(" ", text)
    snippet = _numeric_snippet(remainder)
    if snippet is not None:
        problems.append(f"{where}: contains a number written directly ({snippet!r}); use a fact placeholder")
    words = find_number_words(remainder)
    if words:
        listed = ", ".join(repr(word) for word in dict.fromkeys(word.lower() for word in words))
        problems.append(
            f"{where}: contains a number written as a word ({listed}); use a fact placeholder or rephrase without a quantity"
        )
    moves = find_fx_direction_words(text, facts)
    if moves:
        listed = ", ".join(repr(word) for word in dict.fromkeys(word.lower() for word in moves))
        problems.append(
            f"{where}: says in its own words which way the exchange rate or a currency moves ({listed}); "
            "state direction only by citing {{fx.direction}} or a scenario's break_even_move fact"
        )
    if "{" in remainder or "}" in remainder:
        problems.append(f"{where}: contains a malformed placeholder")
    return problems


def render(text: str, facts: Mapping[str, Fact]) -> list[Segment]:
    """Split grounded text into literal and fact segments. Call only after ``find_problems`` is empty."""
    segments: list[Segment] = []
    position = 0
    for match in PLACEHOLDER.finditer(text):
        if match.start() > position:
            segments.append(Segment("text", text[position : match.start()]))
        fact = facts[match.group(1)]
        segments.append(Segment("fact", fact.display, fact_id=fact.id, label=fact.label))
        position = match.end()
    if position < len(text):
        segments.append(Segment("text", text[position:]))
    return segments
