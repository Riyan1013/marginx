"""Cross-Border Scenario Studio.

A thin layer around the legacy per-unit engine (``finance.engine``). It adds
the three things the engine does not model: FX conversion of source-currency
costs, Best/Base/Worst scenarios, and the break-even exchange rate. Every
other figure (fees, profit, margin, break-even price) comes straight from the
engine, which is imported and never modified.

Modules:
    service -- pure, framework-free analysis (no FastAPI, no Pydantic)
    schemas -- Pydantic v2 request/response models (camelCase JSON contract)
    routes  -- FastAPI router exposing POST /api/v1/studio/analysis

This package is a deliberate bridge: it lives outside ``finance/calc`` because
``calc`` is forbidden from importing the legacy engine.
"""
