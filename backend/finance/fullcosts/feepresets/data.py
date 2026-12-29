"""Reads etsy.json. A figure without its source, page date entry or check date stops the app."""

from __future__ import annotations

from datetime import date
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from ..schemas import Money

FILE = Path(__file__).with_name("etsy.json")

Country = Literal["IN", "GB"]
Text = Annotated[str, Field(min_length=1)]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Source(_Strict):
    title: Text
    url: Annotated[str, Field(pattern=r"^https://(www|help)\.etsy\.com/\S+$")]
    #: The "last updated" date on the page. Always written: null means the page shows none.
    page_date: date | None


class Rule(_Strict):
    source: Text
    checked_on: date


class Figure(Rule):
    value: Money  # a decimal string
    unit: Literal["percent", "USD", "GBP", "INR"]
    per: Literal["order", "order total", "unit sold"]
    countries: Annotated[list[Country], Field(min_length=1)]


class FeeData(_Strict):
    marketplace: Text
    warn_after_days: Annotated[int, Field(gt=0)]
    sources: dict[str, Source]
    figures: dict[str, Figure]
    rules: dict[str, Rule]

    @model_validator(mode="after")
    def _every_source_is_known(self) -> FeeData:
        for name, entry in {**self.figures, **self.rules}.items():
            source = self.sources.get(entry.source)
            if source is None:
                raise ValueError(f"{name}: unknown source {entry.source!r}")
            if source.page_date and entry.checked_on < source.page_date:
                raise ValueError(f"{name}: checked before the date of its page")
        return self

    def oldest_check(self) -> date:
        return min(entry.checked_on for entry in (*self.figures.values(), *self.rules.values()))


def load(text: str | None = None) -> FeeData:
    return FeeData.model_validate_json(FILE.read_text(encoding="utf-8") if text is None else text)


ETSY = load()
