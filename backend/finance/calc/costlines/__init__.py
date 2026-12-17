"""Cost-line models and vocabularies (M1-3 costlines, task C1).

C1 delivers the J1 model layer only: the frozen dataclasses of
``models`` and the controlled vocabularies of ``vocab``. Invariant
checking (CL-01..CL-18), the J4 confidence policy, aggregation,
persistence and HTTP integration are later tasks; CL-19 (persisted-run
immutability) is an M2 persistence obligation and nothing here claims
it.

Import surface (E1): this package imports only the standard library,
``finance.calc.money`` and ``finance.calc.errors``.

Python compatibility: the documented minimum is Python 3.10+. The
models rely on Python 3.10 dataclass features (``slots=True`` and
keyword-only fields, the latter carrying the empty-tuple defaults of
the four optional collections inside the fixed J1 field order) and on
PEP 604 union annotations evaluated at runtime (``Decimal | None``);
no Python 3.9 support is provided. The local project runs Python
3.13. Precision note: ``vocab.StrEnum`` - the approved M1-2
``ErrorCode`` registry flavour - itself requires Python 3.11+, so the
package's import-time floor is 3.11 in practice; the implementation is
deliberately unchanged on either count.
"""

from .models import (
    Allocation,
    Calculation,
    ConvertedAmount,
    CostLine,
    Fx,
    LineWarning,
    Offsets,
    OriginalAmount,
    Override,
    ProvenanceItem,
    Rounding,
    RuleRef,
    StatusReason,
)
from .vocab import (
    CATEGORY_LINE_TYPE,
    CATEGORY_OWNER,
    CONFIDENCE_POLICY_VERSION,
    SCHEMA_VERSION,
    Confidence,
    Freshness,
    FxRateType,
    InputBasis,
    LineType,
    Origin,
    Owner,
    OverriddenParameter,
    Payer,
    PriceDependency,
    RuleType,
    Status,
    VerificationStatus,
)

__all__ = [
    # vocab: constants and J3 tables
    "CATEGORY_LINE_TYPE",
    "CATEGORY_OWNER",
    "CONFIDENCE_POLICY_VERSION",
    "SCHEMA_VERSION",
    # vocab: enums
    "Confidence",
    "Freshness",
    "FxRateType",
    "InputBasis",
    "LineType",
    "Origin",
    "Owner",
    "OverriddenParameter",
    "Payer",
    "PriceDependency",
    "RuleType",
    "Status",
    "VerificationStatus",
    # models
    "Allocation",
    "Calculation",
    "ConvertedAmount",
    "CostLine",
    "Fx",
    "LineWarning",
    "Offsets",
    "OriginalAmount",
    "Override",
    "ProvenanceItem",
    "Rounding",
    "RuleRef",
    "StatusReason",
]
