"""Cost model 2.0 evaluator (docs/COST-MODEL.md).

Served only by ``finance.fullcosts`` (the Full costs preview), and only while
``COST_MODEL_ENABLED``, the code-constant feature switch, is True. It is False
in the repository. Studio, Legends and saved analyses do not use it.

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
