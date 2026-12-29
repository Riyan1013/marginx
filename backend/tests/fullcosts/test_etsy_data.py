"""etsy.json: every figure with its source, page date and check date, or it does not load."""

from __future__ import annotations

import json
import re
from decimal import Decimal as D
from pathlib import Path

import pytest
from pydantic import ValidationError

from finance.fullcosts.feepresets.data import ETSY, FILE, load

RAW = json.loads(FILE.read_text(encoding="utf-8"))


def changed(change) -> str:
    raw = json.loads(json.dumps(RAW))
    change(raw)
    return json.dumps(raw)


def test_the_figures_are_the_approved_ones():
    assert {name: (figure.value, figure.unit) for name, figure in ETSY.figures.items()} == {
        "listing_fee": (D("0.20"), "USD"),
        "transaction_fee": (D("6.5"), "percent"),
        "regulatory_fee_in": (D("0.05"), "percent"),
        "regulatory_fee_gb": (D("0.48"), "percent"),
        "payment_percent_in": (D("5"), "percent"),
        "payment_fixed_in": (D("25"), "INR"),
        "payment_percent_in_other_page": (D("3"), "percent"),
        "payment_fixed_in_other_page": (D("10"), "INR"),
        "payment_percent_gb": (D("4"), "percent"),
        "payment_fixed_gb": (D("0.20"), "GBP"),
        "offsite_ads_standard": (D("15"), "percent"),
        "offsite_ads_reduced": (D("12"), "percent"),
        "offsite_ads_cap": (D("100"), "USD"),
    }
    assert ETSY.warn_after_days == 60
    assert ETSY.oldest_check().isoformat() == "2026-12-29"
    assert {name: str(source.page_date) for name, source in ETSY.sources.items() if source.page_date} == {
        "fees_policy": "2026-10-05", "payments_policy": "2026-11-24"}


@pytest.mark.parametrize("name", list(RAW["figures"]))
@pytest.mark.parametrize("key", ["source", "checked_on", "value", "unit", "countries", "per"])
def test_a_figure_without_any_of_its_facts_is_refused(name, key):
    with pytest.raises(ValidationError):
        load(changed(lambda raw: raw["figures"][name].pop(key)))


@pytest.mark.parametrize("name", list(RAW["figures"]))
@pytest.mark.parametrize("key", ["source", "checked_on"])
@pytest.mark.parametrize("empty", ["", None])
def test_an_empty_source_or_check_date_is_refused(name, key, empty):
    with pytest.raises(ValidationError):
        load(changed(lambda raw: raw["figures"][name].update({key: empty})))


@pytest.mark.parametrize("change", [
    lambda raw: raw["sources"].pop("fees_policy"),  # a figure's source is gone
    lambda raw: raw["figures"]["listing_fee"].update(source="somewhere"),
    lambda raw: raw["rules"]["uk_seller_accounts_for_vat"].pop("source"),
    lambda raw: raw["sources"]["offsite_ads"].pop("page_date"),  # "shows none" must be written as null
    lambda raw: raw["sources"]["fees_policy"].update(url=""),
    lambda raw: raw["sources"]["fees_policy"].update(url="https://example.com/fees"),
    lambda raw: raw["sources"]["fees_policy"].update(title=""),
    lambda raw: raw["figures"]["listing_fee"].update(checked_on="2026-10-04"),  # before its page's date
    lambda raw: raw["figures"]["listing_fee"].update(value=0.2),  # never a float
    lambda raw: raw["figures"]["listing_fee"].update(note="?"),
])
def test_other_gaps_are_refused(change):
    with pytest.raises(ValidationError):
        load(changed(change))


def test_no_fee_is_written_anywhere_else():
    """The code around etsy.json reads its figures from there."""
    for path in Path(FILE.parent).glob("*.py"):
        code = re.sub(r'"""[\s\S]*?"""|#.*', "", path.read_text(encoding="utf-8"))
        assert not re.findall(r"\b(?:6\.5|0\.05|0\.48|0\.20?|25|6\.55|6\.98)\b", code), path.name
