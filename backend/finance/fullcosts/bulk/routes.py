"""POST /api/v1/cost-model/bulk (registered only while Full costs is on)."""

import asyncio
import time
from collections import Counter
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager
from datetime import datetime, timezone

from anyio import CapacityLimiter, to_thread
from fastapi import APIRouter, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from ...calc.costmodel.vocab import CALCULATION_VERSION
from ...safety.clientip import identify
from ..schemas import SellingMethod
from .schemas import BulkRequest, BulkResponse, BulkRow, BulkRowOut
from .service import CURRENCY_WEAKEN_PERCENT, FREIGHT_INCREASE_PERCENT, check_row

router = APIRouter(prefix="/api/v1/cost-model", tags=["cost-model"])

MAX_BODY_BYTES = 128 * 1024
#: Rows calculated before other work, and other visitors' batches, get a turn.
SLICE = 5
#: After each slice the server rests for this share of the time the slice took. On
#: a small server (a tenth of a processor) that is when Studio gets its answers.
REST = 0.5
#: One slice at a time for the whole server, on a thread of its own, so bulk
#: checks never use up the threads that Studio's requests run on.
_ONE_AT_A_TIME = CapacityLimiter(1)

#: Batches accepted at the same time: for the whole server, and for one visitor (the
#: page sends one at a time). More are asked to come back, so that nobody's batch
#: waits longer than the page does.
MAX_AT_ONCE = 20
MAX_PER_VISITOR = 2
BUSY_RETRY_SECONDS = 5
#: The page gives up after 110 seconds. Work past this point would be for nobody.
DEADLINE_SECONDS = 100
_running: Counter[str] = Counter()

BUSY = "The server is busy with other checks. Try again in a few seconds."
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


def _busy(status_code: int) -> HTTPException:
    return HTTPException(status_code=status_code, detail=BUSY, headers={"Retry-After": str(BUSY_RETRY_SECONDS)})


@contextmanager
def _a_place(request: Request) -> Iterator[None]:
    """Counts this batch while it runs. Refuses it when the server, or this visitor, has enough."""
    caller = identify(request.headers, request.client.host if request.client else None)
    # Only in "visitor" mode is the key one person; otherwise many people may share it.
    full = caller.mode == "visitor" and _running[caller.key] >= MAX_PER_VISITOR
    if full or _running.total() >= MAX_AT_ONCE:
        raise _busy(429)
    _running[caller.key] += 1
    try:
        yield
    finally:
        _running[caller.key] -= 1
        if not _running[caller.key]:
            del _running[caller.key]


@asynccontextmanager
async def _until_gone(request: Request) -> AsyncIterator[asyncio.Task[None]]:
    """A task that is done once the visitor has gone (the body must be read already).

    ``request.is_disconnected()`` never notices behind this app's middleware.
    """

    async def watch() -> None:
        while (await request.receive())["type"] != "http.disconnect":
            pass

    task = asyncio.create_task(watch())
    try:
        yield task
    finally:
        task.cancel()


def _check_slice(method: SellingMethod, part: list[BulkRow], now: datetime) -> list[BulkRowOut]:
    """Runs on the one bulk thread, and rests there, so that nobody else's slice starts meanwhile."""
    started = time.perf_counter()
    rows = [check_row(method, row, now) for row in part]
    time.sleep((time.perf_counter() - started) * REST)
    return rows


@router.post("/bulk", response_model=BulkResponse, response_model_by_alias=True)
async def bulk_check(request: Request) -> BulkResponse:
    """Up to 50 products, each calculated as POST /evaluate does, plus the risk test.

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
    give_up_at = time.monotonic() + DEADLINE_SECONDS
    rows: list[BulkRowOut] = []
    with _a_place(request):
        async with _until_gone(request) as gone:
            for start in range(0, len(batch.rows), SLICE):
                if gone.done() or time.monotonic() > give_up_at:
                    raise _busy(503)
                part = batch.rows[start : start + SLICE]
                rows += await to_thread.run_sync(_check_slice, batch.selling_method, part, now, limiter=_ONE_AT_A_TIME)
    return BulkResponse(
        calculation_version=CALCULATION_VERSION,
        selling_currency="USD" if batch.selling_method.is_india else "GBP",
        freight_increase_percent=FREIGHT_INCREASE_PERCENT,
        currency_weaken_percent=CURRENCY_WEAKEN_PERCENT,
        rows=rows,
    )
