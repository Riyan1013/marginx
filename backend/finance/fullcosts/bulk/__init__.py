"""Bulk check: many products through the Full costs evaluator.

No calculation is written here. Each row goes through the same three calls as
POST /api/v1/cost-model/evaluate, and the risk test calls the same evaluator
again with two inputs changed. Nothing is stored or logged.

Modules:
    schemas   -- the batch request and the short result of each row
    service   -- one row: result, risk test, label, or its errors
    routes    -- POST /api/v1/cost-model/bulk, with its own size limit

It follows the Full costs switch (COST_MODEL_ENABLED). Its rate limit is the
"bulk" group in finance/safety/limits.py.
"""

from fastapi import FastAPI

from ...calc.costmodel import vocab


def include_bulk_check(app: FastAPI) -> bool:
    """Register the route when Full costs is on. Returns whether it did."""
    if not vocab.COST_MODEL_ENABLED:
        return False
    from .routes import router

    app.include_router(router)
    return True
