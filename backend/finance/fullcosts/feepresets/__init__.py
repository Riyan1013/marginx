"""Marketplace fee presets for Full costs: today, Etsy.

MarginX is not connected with or endorsed by Etsy. The figures were read on
Etsy's public pages; ``etsy.json`` holds every one of them with its source, the
date shown on that page (null when the page shows none) and the day we checked.

A preset only suggests what to type in four fee fields, in the selling currency.
The profit always comes from the Full costs evaluator, which knows nothing of Etsy.

Modules:
    etsy.json -- every Etsy figure, and the only place one is written
    data      -- reads that file, and refuses a figure without source or dates
    schemas   -- request and response models
    service   -- the four fields, the Offsite Ads cap, and the "from an ad" profit
    routes    -- POST /api/v1/fee-presets/etsy and /etsy/offsite-ad

It follows the Full costs switch (COST_MODEL_ENABLED).
"""

from fastapi import FastAPI

from ...calc.costmodel import vocab


def include_fee_presets(app: FastAPI) -> bool:
    """Register the routes when Full costs is on. Returns whether it did."""
    if not vocab.COST_MODEL_ENABLED:
        return False
    from .routes import router

    app.include_router(router)
    return True
