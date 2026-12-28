"""POST /api/v1/cost-model/bulk (registered only while Full costs is on)."""

from datetime import datetime, timezone

from anyio import CapacityLimiter, to_thread
from fastapi import APIRouter, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from ...calc.costmodel.vocab import CALCULATION_VERSION
from .schemas import BulkRequest, BulkResponse, BulkRowOut
from .service import CURRENCY_WEAKEN_PERCENT, FREIGHT_INCREASE_PERCENT, check_row

router = APIRouter(prefix="/api/v1/cost-model", tags=["cost-model"])

MAX_BODY_BYTES = 256 * 1024
#: Rows calculated before other work, and other visitors' batches, get a turn.
SLICE = 20
#: One slice at a time for the whole server, on a thread of its own, so bulk
#: checks never use up the threads that Studio's requests run on.
_ONE_AT_A_TIME = CapacityLimiter(1)

TOO_LARGE = "This batch is too large. Send fewer products at a time."


async def _read_capped(request: Request) -> bytes:
    """The body, refused as soon as it passes the limit (Content-Length can be missing or wrong)."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_BODY_BYTES:
        raise HTTPException(status_code=413, detail=TOO_LARGE)
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BODY_BYTES:
            raise HTTPException(status_code=413, detail=TOO_LARGE)
    return bytes(body)


@router.post("/bulk", response_model=BulkResponse, response_model_by_alias=True)
async def bulk_check(request: Request) -> BulkResponse:
    """Up to 100 products, each calculated as POST /evaluate does, plus the risk test.

    Rows with invalid values come back with their errors; the others are still
    calculated. Nothing is stored.
    """
    try:
        batch = BulkRequest.model_validate_json(await _read_capped(request))
    except ValidationError as exc:
        raise RequestValidationError(
            [{**item, "loc": ("body", *item["loc"])} for item in exc.errors(include_url=False)]
        ) from exc

    now = datetime.now(timezone.utc)  # one moment for the whole batch
    rows: list[BulkRowOut] = []
    for start in range(0, len(batch.rows), SLICE):
        part = batch.rows[start : start + SLICE]
        rows += await to_thread.run_sync(
            lambda: [check_row(batch.selling_method, row, now) for row in part], limiter=_ONE_AT_A_TIME
        )
    return BulkResponse(
        calculation_version=CALCULATION_VERSION,
        selling_currency="USD" if batch.selling_method.is_india else "GBP",
        freight_increase_percent=FREIGHT_INCREASE_PERCENT,
        currency_weaken_percent=CURRENCY_WEAKEN_PERCENT,
        rows=rows,
    )
