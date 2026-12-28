"""Request and response of POST /api/v1/cost-model/bulk.

A file is sent in batches, so no single request is long. ``values`` is what
the single Full costs route takes, without the selling method. It is checked
row by row (``service``), so one bad row never refuses the others.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from ..schemas import SellingMethod

MAX_ROWS = 100

Status = Literal["PROFITABLE", "BREAK_EVEN", "LOSS"]
Risk = Literal["loses_money", "at_risk", "healthy"]


class _Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


class BulkRow(_Model):
    row: Annotated[int, Field(strict=True, ge=1, le=10_000_000)]  # the caller's row number, sent back unchanged
    values: dict[str, Any]


class BulkRequest(_Model):
    selling_method: SellingMethod
    rows: Annotated[list[BulkRow], Field(min_length=1, max_length=MAX_ROWS)]


class RowResult(_Model):
    """The figures the single route shows for the same inputs, as the same text."""

    profit: str
    status: Status
    status_note: str | None
    margin_percent: str
    break_even_price: str | None  # None: no price covers these costs


class RiskTest(_Model):
    """The same product with dearer delivery and a weaker selling currency."""

    freight: str  # as typed, after the increase
    exchange_rate: str | None  # None: nothing is converted, so the currency change was skipped
    profit: str
    status: Status
    status_note: str | None


class RowError(_Model):
    field: str  # request field, camelCase; "" for the whole row
    message: str


class BulkRowOut(_Model):
    """Either a result with its risk test, or the errors of the row."""

    row: int
    risk: Risk | None = None
    result: RowResult | None = None
    risk_test: RiskTest | None = None
    errors: list[RowError] = []


class BulkResponse(_Model):
    calculation_version: str
    selling_currency: str
    freight_increase_percent: int
    currency_weaken_percent: int
    rows: list[BulkRowOut]  # in the order they were sent
