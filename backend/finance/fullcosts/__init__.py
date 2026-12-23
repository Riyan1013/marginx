"""Full costs (Preview): the HTTP surface of cost model 2.0 (docs/COST-MODEL.md).

It calls the approved evaluator (``finance.calc.costmodel``) and the protected
engine (imported, never modified), and only turns their results into labels,
rules and steps. It lives outside ``finance/calc`` because calc code may never
import the engine.

Modules:
    schemas   -- request (inputs only, decimal strings) and response models
    service   -- request -> evaluator inputs, the quick estimate, the steps
    explain   -- labels, rules, bases and sentences shown to the user
    routes    -- POST /api/v1/cost-model/evaluate

Switch: ``COST_MODEL_ENABLED`` in finance/calc/costmodel/vocab.py. While it is
False the route is not registered and the app behaves exactly as before. The
frontend has its own switch in lib/costmodel/config.ts.
"""

from fastapi import FastAPI

from ..calc.costmodel import vocab


def include_full_costs(app: FastAPI) -> bool:
    """Register the route when the switch is on. Returns whether it did."""
    if not vocab.COST_MODEL_ENABLED:
        return False
    from .routes import router

    app.include_router(router)
    return True
