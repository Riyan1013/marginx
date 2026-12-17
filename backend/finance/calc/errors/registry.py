"""Read-only catalog of every registered code (M1-2 Task 1).

Standard library only (E1). This package depends on
``finance.calc.money`` for the three decimal-grammar wire strings, as
the E1 table allows (errors may depend on money); money never imports
this package, so there is no import cycle.

The catalog maps every :class:`~finance.calc.errors.codes.ErrorCode`
member to an immutable :class:`CodeSpec` holding its family and a
one-line description. ``REGISTRY`` is a ``MappingProxyType``: callers
can read it but never mutate it. The lookup helpers are the supported
access path, and :func:`validate_registry` re-checks every invariant
(the M1-2 gate: every code exists exactly once).

Task 1 scope: codes and catalog only. The error item model and the
envelope builder are M1-2 steps 2 and 3 and are deliberately absent.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from types import MappingProxyType

from ..money import errors as money_errors
from .codes import ErrorCode, ErrorFamily

__all__ = [
    "REGISTRY",
    "CodeSpec",
    "all_codes",
    "codes_in_family",
    "get_spec",
    "is_registered",
    "validate_registry",
]

#: The exact number of canonical codes (approved design: 37).
_EXPECTED_CODE_COUNT = 37

#: Wire strings owned by ``finance.calc.money.errors`` and reused by the
#: enum. ``validate_registry`` uses this mapping to re-assert the single
#: definition of these strings.
_MONEY_OWNED: Mapping[ErrorCode, str] = {
    ErrorCode.INVALID_DECIMAL: money_errors.INVALID_DECIMAL,
    ErrorCode.AMOUNT_OUT_OF_RANGE: money_errors.AMOUNT_OUT_OF_RANGE,
    ErrorCode.SCALE_EXCEEDED: money_errors.SCALE_EXCEEDED,
}


@dataclass(frozen=True)
class CodeSpec:
    """Immutable catalog entry for one canonical code."""

    #: The code this entry describes.
    code: ErrorCode

    #: Where the code may appear (J2 kind, CA-4).
    family: ErrorFamily

    #: One-line summary of the code's meaning (developer-facing).
    description: str


_SPECS: tuple[CodeSpec, ...] = (
    # -- status reasons ---------------------------------------------------
    CodeSpec(
        ErrorCode.MISSING_INPUT,
        ErrorFamily.STATUS_REASON,
        "A required scenario input, for example the HS code, is absent.",
    ),
    CodeSpec(
        ErrorCode.NO_MATCHING_RULE,
        ErrorFamily.STATUS_REASON,
        "No rule matched a required group; never treated as zero.",
    ),
    CodeSpec(
        ErrorCode.OUTSIDE_VALIDITY,
        ErrorFamily.STATUS_REASON,
        "Rules exist for the group but none is valid on the as-of date.",
    ),
    CodeSpec(
        ErrorCode.AMBIGUOUS_RULE,
        ErrorFamily.STATUS_REASON,
        "An exclusive group matched more than one rule.",
    ),
    CodeSpec(
        ErrorCode.DEPENDENCY_MISSING,
        ErrorFamily.STATUS_REASON,
        "An upstream line this line depends on is missing.",
    ),
    CodeSpec(
        ErrorCode.OPTIONAL_NOT_PROVIDED,
        ErrorFamily.STATUS_REASON,
        "An optional component was not supplied.",
    ),
    CodeSpec(
        ErrorCode.CURRENCY_RATE_STALE_BLOCKED,
        ErrorFamily.STATUS_REASON,
        "FX data is stale and the freshness policy blocks its use.",
    ),
    CodeSpec(
        ErrorCode.INCLUDED_IN_INPUT,
        ErrorFamily.STATUS_REASON,
        "Another line already includes this cost.",
    ),
    CodeSpec(
        ErrorCode.FIXTURE_DATA,
        ErrorFamily.STATUS_REASON,
        "Value rests on illustrative fixture data.",
    ),
    CodeSpec(
        ErrorCode.DECLARED_OUT_OF_SCOPE,
        ErrorFamily.STATUS_REASON,
        "The corridor declares this component out of scope.",
    ),
    # -- warnings ---------------------------------------------------------
    CodeSpec(
        ErrorCode.RULE_UNVERIFIED,
        ErrorFamily.WARNING,
        "The rule rests on unverified data (for example verification"
        " status fixture).",
    ),
    CodeSpec(
        ErrorCode.FX_STALE,
        ErrorFamily.WARNING,
        "The FX observation is stale, but the freshness policy allows"
        " its use.",
    ),
    CodeSpec(
        ErrorCode.FX_RATE_AGE,
        ErrorFamily.WARNING,
        "The FX observation is from an earlier business day than the"
        " as-of date.",
    ),
    CodeSpec(
        ErrorCode.HS_CODE_USER_DECLARED,
        ErrorFamily.WARNING,
        "The HS code was declared by the user and not independently"
        " verified.",
    ),
    CodeSpec(
        ErrorCode.CUSTOMS_RATE_APPROXIMATED,
        ErrorFamily.WARNING,
        "A customs-valued line uses the reference mid rate instead of an"
        " officially notified rate.",
    ),
    CodeSpec(
        ErrorCode.OPTIONAL_COMPONENT_NOT_PROVIDED,
        ErrorFamily.WARNING,
        "An optional component was not provided, so the computed amount"
        " may be understated.",
    ),
    CodeSpec(
        ErrorCode.BREAK_EVEN_NON_MONOTONIC,
        ErrorFamily.WARNING,
        "Break-even has more than one window; the headline is the start"
        " of the last window.",
    ),
    CodeSpec(
        ErrorCode.NONLINEAR_BASE_UNSUPPORTED,
        ErrorFamily.WARNING,
        "A gate or slab compares a base that is not price-affine, so"
        " break-even is not computable for it.",
    ),
    # -- run and parity codes ----------------------------------------------
    CodeSpec(
        ErrorCode.BREAK_EVEN_UNVERIFIED,
        ErrorFamily.RUN_PARITY,
        "The rounded break-even profit could not be verified within ten"
        " increment steps.",
    ),
    CodeSpec(
        ErrorCode.ENGINE_MAPPING_LOSSY,
        ErrorFamily.RUN_PARITY,
        "The run cannot be mapped to the legacy engine without loss"
        " (for example a credit larger than its bucket); it is excluded"
        " from parity comparison.",
    ),
    # -- request errors -----------------------------------------------------
    CodeSpec(
        ErrorCode.OVERRIDE_MUST_TARGET_RATE,
        ErrorFamily.REQUEST_ERROR,
        "An amount override was sent for a non-fixed line.",
    ),
    CodeSpec(
        ErrorCode.INVALID_DECIMAL,
        ErrorFamily.REQUEST_ERROR,
        "The value is not a string in the accepted decimal grammar.",
    ),
    CodeSpec(
        ErrorCode.AMOUNT_OUT_OF_RANGE,
        ErrorFamily.REQUEST_ERROR,
        "The value is above the limit for its kind.",
    ),
    CodeSpec(
        ErrorCode.SCALE_EXCEEDED,
        ErrorFamily.REQUEST_ERROR,
        "The value has more fractional digits than its kind allows.",
    ),
    CodeSpec(
        ErrorCode.UNKNOWN_FLAG,
        ErrorFamily.REQUEST_ERROR,
        "The request carries a flag key that the corridor input registry"
        " does not declare.",
    ),
    CodeSpec(
        ErrorCode.UNKNOWN_COMPONENT,
        ErrorFamily.REQUEST_ERROR,
        "The request references a component key the corridor does not"
        " define.",
    ),
    CodeSpec(
        ErrorCode.UNSUPPORTED_CALCULATION_CURRENCY,
        ErrorFamily.REQUEST_ERROR,
        "The calculation currency is not in the corridor's allowed"
        " list.",
    ),
    CodeSpec(
        ErrorCode.CORRIDOR_NOT_AVAILABLE,
        ErrorFamily.REQUEST_ERROR,
        "The requested corridor is not configured or not available.",
    ),
    CodeSpec(
        ErrorCode.FIXTURE_DATA_NOT_ALLOWED,
        ErrorFamily.REQUEST_ERROR,
        "The corridor is fixture-verified, but the environment does not"
        " allow fixture data.",
    ),
    CodeSpec(
        ErrorCode.OVERRIDE_NOT_ALLOWED,
        ErrorFamily.REQUEST_ERROR,
        "The override targets a gate or a valuation, which cannot be"
        " overridden.",
    ),
    CodeSpec(
        ErrorCode.OVERRIDE_TARGET_UNKNOWN,
        ErrorFamily.REQUEST_ERROR,
        "The override's target is unknown.",
    ),
    CodeSpec(
        ErrorCode.INCLUDES_NOT_ALLOWED,
        ErrorFamily.REQUEST_ERROR,
        "An input includes a component it is not allowed to include.",
    ),
    CodeSpec(
        ErrorCode.RESULT_OUT_OF_RANGE,
        ErrorFamily.REQUEST_ERROR,
        "A computed result is beyond the allowed range.",
    ),
    CodeSpec(
        ErrorCode.CREDIT_EXCEEDS_TARGET,
        ErrorFamily.REQUEST_ERROR,
        "A user-supplied credit exceeds the rounded amount of the"
        " expense it offsets.",
    ),
    # -- internal codes -----------------------------------------------------
    CodeSpec(
        ErrorCode.INTERNAL_ERROR,
        ErrorFamily.INTERNAL_ERROR,
        "An unexpected failure; the message carries only a correlation"
        " id.",
    ),
    CodeSpec(
        ErrorCode.CALCULATION_ERROR,
        ErrorFamily.INTERNAL_ERROR,
        "An arithmetic exception escaped the calculation; no partial run"
        " is returned.",
    ),
    CodeSpec(
        ErrorCode.INVARIANT_VIOLATION,
        ErrorFamily.INTERNAL_ERROR,
        "An invariant failed; no partial run is returned.",
    ),
)

def _build_registry(specs: Sequence[CodeSpec]) -> dict[ErrorCode, CodeSpec]:
    """Build the code-to-spec mapping, refusing duplicate entries.

    A dict comprehension would silently keep only the last spec for a
    duplicated code; this builder raises instead, so a corrupted
    ``_SPECS`` table aborts the import rather than shipping a registry
    that quietly lost an entry.
    """
    mapping: dict[ErrorCode, CodeSpec] = {}
    for spec in specs:
        if spec.code in mapping:
            raise RuntimeError(
                f"duplicate CodeSpec entries for {spec.code!r}"
            )
        mapping[spec.code] = spec
    return mapping


#: The read-only registry: every canonical code mapped to its spec, in
#: canonical order (family by family, source order within a family).
#: Built through :func:`_build_registry`, so duplicate ``_SPECS``
#: entries fail loudly at import time instead of silently overwriting
#: each other.
REGISTRY: Mapping[ErrorCode, CodeSpec] = MappingProxyType(
    _build_registry(_SPECS)
)


def get_spec(code: ErrorCode | str) -> CodeSpec:
    """Return the read-only catalog entry for ``code``.

    ``code`` may be an :class:`ErrorCode` member or its canonical wire
    string. The lookup is exact and case-sensitive because codes are
    identifiers and are never transformed (CA-5).

    Raises:
        ValueError: if ``code`` is not one of the 37 canonical values.
        KeyError: if ``code`` is canonical but unregistered, which is a
            registry integrity violation (see :func:`validate_registry`).
    """
    return REGISTRY[ErrorCode(code)]


def is_registered(code: object) -> bool:
    """Return ``True`` iff ``code`` is a canonical, registered code.

    Total for any input, never raising: values that are neither an
    :class:`ErrorCode` member nor a string (``None``, integers, other
    objects) return ``False``, and unknown or malformed strings also
    return ``False``. Lookups of actual strings stay exact and
    case-sensitive (CA-5: codes are never transformed).
    """
    if not isinstance(code, (ErrorCode, str)):
        return False
    try:
        key = ErrorCode(code)
    except (TypeError, ValueError):
        # TypeError is defensive: the guard above already rejects
        # non-string inputs, so exotic str subclasses are the only way
        # to reach it.
        return False
    return key in REGISTRY


def all_codes() -> tuple[ErrorCode, ...]:
    """Return all 37 codes in canonical registry order.

    The order is deterministic: family by family, in the order the
    families are declared, and within a family in source order.
    """
    return tuple(REGISTRY)


def codes_in_family(family: ErrorFamily | str) -> tuple[ErrorCode, ...]:
    """Return the codes of ``family`` in canonical registry order.

    Raises:
        ValueError: if ``family`` is not one of the five family values.
    """
    wanted = ErrorFamily(family)
    return tuple(
        code for code, spec in REGISTRY.items() if spec.family == wanted
    )


def validate_registry() -> None:
    """Re-check every registry invariant.

    Return ``None`` when the registry is intact; raise ``RuntimeError``
    describing every violation at once otherwise. Invariants:

    1. ``ErrorCode`` defines exactly ``_EXPECTED_CODE_COUNT`` members.
    2. No member is an alias (names and values are unique).
    3. Every member's wire value equals its member name.
    4. ``_SPECS`` holds exactly ``_EXPECTED_CODE_COUNT`` entries.
    5. Every ``ErrorCode`` member appears exactly once in ``_SPECS``,
       and no ``_SPECS`` entry carries a foreign (non-member) code.
    6. Every member has a catalog entry and every catalog key is a
       canonical member (completeness, both directions).
    7. Every entry is filed under its own code.
    8. Every family is represented by at least one code.
    9. The three decimal-grammar codes still equal the constants owned
       by ``finance.calc.money.errors`` (single definition of the wire
       strings).
    """
    problems: list[str] = []
    members = list(ErrorCode)

    if len(members) != _EXPECTED_CODE_COUNT:
        problems.append(
            f"ErrorCode defines {len(members)} members, expected"
            f" {_EXPECTED_CODE_COUNT}"
        )
    if len(ErrorCode.__members__) != len(members):
        problems.append(
            "ErrorCode defines aliased members; values must be unique"
        )
    for member in members:
        if member.value != member.name:
            problems.append(
                f"{member.name}: wire value {member.value!r} differs"
                " from the member name"
            )

    specs = list(_SPECS)
    if len(specs) != _EXPECTED_CODE_COUNT:
        problems.append(
            f"_SPECS holds {len(specs)} entries, expected"
            f" {_EXPECTED_CODE_COUNT}"
        )
    foreign_codes = [
        spec.code for spec in specs if not isinstance(spec.code, ErrorCode)
    ]
    if foreign_codes:
        problems.append(
            "_SPECS holds entries whose code is not an ErrorCode member: "
            + ", ".join(repr(code) for code in foreign_codes)
        )
    occurrences = Counter(spec.code for spec in specs)
    for member in members:
        count = occurrences.get(member, 0)
        if count == 0:
            problems.append(f"{member.name} is missing from _SPECS")
        elif count > 1:
            problems.append(
                f"{member.name} appears {count} times in _SPECS"
            )

    if len(REGISTRY) != _EXPECTED_CODE_COUNT:
        problems.append(
            f"registry holds {len(REGISTRY)} entries, expected"
            f" {_EXPECTED_CODE_COUNT}"
        )
    missing = [member.name for member in members if member not in REGISTRY]
    if missing:
        problems.append(
            "codes without a catalog entry: " + ", ".join(missing)
        )
    foreign = [
        repr(key) for key in REGISTRY if not isinstance(key, ErrorCode)
    ]
    if foreign:
        problems.append(
            "catalog keys that are not ErrorCode members: "
            + ", ".join(foreign)
        )
    for key, spec in REGISTRY.items():
        if spec.code != key:
            problems.append(
                f"catalog entry keyed {key!r} holds a spec for"
                f" {spec.code!r}"
            )

    represented = {spec.family for spec in REGISTRY.values()}
    for family in ErrorFamily:
        if family not in represented:
            problems.append(f"family {family.value!r} has no codes")

    for member, constant in _MONEY_OWNED.items():
        if member.value != constant:
            problems.append(
                f"{member.name} no longer equals the money-owned constant"
                f" {constant!r}"
            )

    if problems:
        raise RuntimeError(
            "error registry integrity violated: " + "; ".join(problems)
        )
