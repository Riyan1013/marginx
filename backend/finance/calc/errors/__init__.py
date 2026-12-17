"""Error registry for the calculation package (M1-2).

Public surface (Task 1):

  * :class:`ErrorCode` - the StrEnum of all 37 canonical codes;
  * :class:`ErrorFamily` - the five code families;
  * :class:`CodeSpec` - the frozen catalog entry type;
  * ``REGISTRY`` - the read-only code-to-spec mapping;
  * ``get_spec`` / ``is_registered`` / ``all_codes`` /
    ``codes_in_family`` / ``validate_registry`` - lookups and checks.

Standard library only (E1). This package depends on
``finance.calc.money`` (allowed by the E1 table) and nothing else;
money never imports this package, so there is no import cycle.

The three decimal-grammar codes keep their wire strings owned by
``finance.calc.money.errors`` and are registered here by import, never
redefined. The bare money constants are deliberately not re-exported
from this package.

M1-2 steps 2 and 3 (the ``ErrorItem`` model and the error envelope
builder) are not part of Task 1 and are absent on purpose.
"""

from .codes import ErrorCode, ErrorFamily
from .registry import (
    REGISTRY,
    CodeSpec,
    all_codes,
    codes_in_family,
    get_spec,
    is_registered,
    validate_registry,
)

__all__ = [
    "REGISTRY",
    "CodeSpec",
    "ErrorCode",
    "ErrorFamily",
    "all_codes",
    "codes_in_family",
    "get_spec",
    "is_registered",
    "validate_registry",
]
