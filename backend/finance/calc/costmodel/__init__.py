"""Cost model 2.0 evaluator, stage 1: hidden (docs/COST-MODEL.md).

Nothing outside the tests uses this package yet: there is no API route and
no UI, and Studio, Legends and saved analyses are unchanged.
``COST_MODEL_ENABLED`` is the code-constant feature switch and stays False.

Imports (E1 row ``costmodel``): ``money`` and ``costlines`` from the calc
package, and the standard library. Never the legacy engine.
"""

from .evaluate import evaluate, expected_profit_at
from .inputs import (
    Amount,
    CostModelInputError,
    CostModelInputs,
    ExchangeRate,
    Problem,
    Returns,
    validate,
)
from .result import BreakEvenPrice, BreakEvenRate, CostModelResult, Display, Line, Warning
from .vocab import (
    CALCULATION_VERSION,
    COST_MODEL_ENABLED,
    BreakEvenPriceKind,
    BreakEvenRateKind,
    Code,
    CostCurrency,
    FeeBase,
    Lane,
    Quote,
    ResultStatus,
    TaxAccountedBy,
)

__all__ = [
    "CALCULATION_VERSION",
    "COST_MODEL_ENABLED",
    "Amount",
    "BreakEvenPrice",
    "BreakEvenPriceKind",
    "BreakEvenRate",
    "BreakEvenRateKind",
    "Code",
    "CostCurrency",
    "CostModelInputError",
    "CostModelInputs",
    "CostModelResult",
    "Display",
    "ExchangeRate",
    "FeeBase",
    "Lane",
    "Line",
    "Problem",
    "Quote",
    "ResultStatus",
    "Returns",
    "TaxAccountedBy",
    "Warning",
    "evaluate",
    "expected_profit_at",
    "validate",
]
