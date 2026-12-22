"""MarginX Market Legends: collectible cards forged from real pricing results.

An isolated module. It calls Scenario Studio's ``analyse_inputs`` (which calls
the protected engine, imported and never modified) and never edits, copies or
reimplements the engine.

Modules:
    config    -- on/off switch (LEGENDS_ENABLED)
    rules     -- versioned rarity rules (rules_v1.json): score, tiers, limits
    adapter   -- engine adapter: base run, stress case, measures
    reasons   -- plain-language reasons for the tier
    schemas   -- request/response models (inputs in, results out)
    artwork   -- card artwork from Cloudflare Workers AI (category + description only)
    routes    -- POST /api/v1/legends/forge, POST /api/v1/legends/artwork
"""

from fastapi import FastAPI

from . import config


def include_legends(app: FastAPI) -> bool:
    """Register the Legends routes when the switch is on. Returns whether it did."""
    if not config.LEGENDS_ENABLED:
        return False
    from .routes import router

    app.include_router(router)
    return True
