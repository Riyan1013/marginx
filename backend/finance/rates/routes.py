"""GET /api/v1/rates/latest: the latest reference rate of one currency pair."""

from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from ..studio.schemas import CurrencyCode
from . import service
from .provider import SOURCE

router = APIRouter(prefix="/api/v1/rates", tags=["rates"])


class LatestRateResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    base: str
    quote: str
    rate: str  # units of quote per 1 base, as a plain decimal string
    source: str
    rate_date: date  # the date the rate is for
    fetched_at: datetime  # when MarginX got it (UTC)
    status: Literal["latest", "last_good"]  # last_good: the provider failed, this is an earlier rate


@router.get("/latest", response_model=LatestRateResponse, response_model_by_alias=True)
def latest_rate(base: CurrencyCode, quote: CurrencyCode, response: Response) -> LatestRateResponse:
    """1 ``base`` = ``rate`` ``quote``. Read-only, and never used by a calculation.

    422: an unsupported currency, or the same one twice. 503: the provider
    failed and there is no earlier good rate.
    """
    response.headers["Cache-Control"] = "no-store"
    if base == quote:
        raise HTTPException(
            status_code=422,
            detail=[{"type": "same_currency", "loc": ["query", "quote"], "msg": "One currency needs no exchange rate"}],
        )
    try:
        latest = service.BOOK.latest(base, quote)
    except service.RateUnavailableError as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "rate_unavailable", "message": "The latest rate is not available right now. You can still type a rate."},
        ) from exc
    return LatestRateResponse(
        base=base,
        quote=quote,
        rate=format(latest.rate.normalize(), "f"),
        source=SOURCE,
        rate_date=latest.rate_date,
        fetched_at=latest.fetched_at,
        status="last_good" if latest.last_good else "latest",
    )
