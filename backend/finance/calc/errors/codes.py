"""Canonical error and warning codes for the calculation package (M1-2).

Standard library only (E1). This module holds the single enum of every
code the calculation API can emit. Sources:

  * J2 "Reason and warning codes in use", as amended (including the L3
    addition of ``DECLARED_OUT_OF_SCOPE``);
  * CA-4 (request-error, warning and internal codes of the new endpoint);
  * CA-13 (``CREDIT_EXCEEDS_TARGET``).

``OVERRIDE_MUST_TARGET_RATE`` is listed by both J2 and CA-4 and is
registered exactly once (project decision). In total: 37 codes.

Ownership rule (M1-2 gate: every code exists exactly once): the wire
strings of the three decimal-grammar codes are owned by
``finance.calc.money.errors`` and reach this package only through the
module-alias import below; they are never redefined here. Every other
code is self-titled (``X = "X"``) and owned by this package.

Every member satisfies ``value == name``, so a code's canonical wire
string is always its member name. Codes are identifiers and are never
transformed (CA-5): value lookups are exact, case-sensitive matches.
"""

from __future__ import annotations

from enum import StrEnum

from ..money import errors as money_errors

__all__ = ["ErrorCode", "ErrorFamily"]


class ErrorFamily(StrEnum):
    """The five families a code can belong to (catalog metadata).

    A code's family records where it may appear: status reasons on cost
    lines and in completeness lists, warnings on lines and run results,
    run and parity codes on run results, request errors in 422 envelopes,
    and internal codes in 500 envelopes.
    """

    STATUS_REASON = "status_reason"
    WARNING = "warning"
    RUN_PARITY = "run_parity"
    REQUEST_ERROR = "request_error"
    INTERNAL_ERROR = "internal_error"


class ErrorCode(StrEnum):
    """Every canonical code: 37 members, no aliases.

    Member order is the canonical registry order: family by family, in
    the order the families are declared in :class:`ErrorFamily`, and
    within a family in source order (J2 first, then CA-4, then CA-13).
    """

    # -- status reasons (J2 as amended; 10) ------------------------------
    MISSING_INPUT = "MISSING_INPUT"
    NO_MATCHING_RULE = "NO_MATCHING_RULE"
    OUTSIDE_VALIDITY = "OUTSIDE_VALIDITY"
    AMBIGUOUS_RULE = "AMBIGUOUS_RULE"
    DEPENDENCY_MISSING = "DEPENDENCY_MISSING"
    OPTIONAL_NOT_PROVIDED = "OPTIONAL_NOT_PROVIDED"
    CURRENCY_RATE_STALE_BLOCKED = "CURRENCY_RATE_STALE_BLOCKED"
    INCLUDED_IN_INPUT = "INCLUDED_IN_INPUT"
    FIXTURE_DATA = "FIXTURE_DATA"
    DECLARED_OUT_OF_SCOPE = "DECLARED_OUT_OF_SCOPE"

    # -- warnings (J2, then CA-4; 8) -------------------------------------
    RULE_UNVERIFIED = "RULE_UNVERIFIED"
    FX_STALE = "FX_STALE"
    FX_RATE_AGE = "FX_RATE_AGE"
    HS_CODE_USER_DECLARED = "HS_CODE_USER_DECLARED"
    CUSTOMS_RATE_APPROXIMATED = "CUSTOMS_RATE_APPROXIMATED"
    OPTIONAL_COMPONENT_NOT_PROVIDED = "OPTIONAL_COMPONENT_NOT_PROVIDED"
    BREAK_EVEN_NON_MONOTONIC = "BREAK_EVEN_NON_MONOTONIC"
    NONLINEAR_BASE_UNSUPPORTED = "NONLINEAR_BASE_UNSUPPORTED"

    # -- run and parity codes (J2; 2) ------------------------------------
    BREAK_EVEN_UNVERIFIED = "BREAK_EVEN_UNVERIFIED"
    ENGINE_MAPPING_LOSSY = "ENGINE_MAPPING_LOSSY"

    # -- request errors (J2, CA-4, CA-13; 14) ----------------------------
    OVERRIDE_MUST_TARGET_RATE = "OVERRIDE_MUST_TARGET_RATE"
    # Wire strings owned by finance.calc.money.errors (CA-4, CA-6);
    # registered here by import, never redefined.
    INVALID_DECIMAL = money_errors.INVALID_DECIMAL
    AMOUNT_OUT_OF_RANGE = money_errors.AMOUNT_OUT_OF_RANGE
    SCALE_EXCEEDED = money_errors.SCALE_EXCEEDED
    UNKNOWN_FLAG = "UNKNOWN_FLAG"
    UNKNOWN_COMPONENT = "UNKNOWN_COMPONENT"
    UNSUPPORTED_CALCULATION_CURRENCY = "UNSUPPORTED_CALCULATION_CURRENCY"
    CORRIDOR_NOT_AVAILABLE = "CORRIDOR_NOT_AVAILABLE"
    FIXTURE_DATA_NOT_ALLOWED = "FIXTURE_DATA_NOT_ALLOWED"
    OVERRIDE_NOT_ALLOWED = "OVERRIDE_NOT_ALLOWED"
    OVERRIDE_TARGET_UNKNOWN = "OVERRIDE_TARGET_UNKNOWN"
    INCLUDES_NOT_ALLOWED = "INCLUDES_NOT_ALLOWED"
    RESULT_OUT_OF_RANGE = "RESULT_OUT_OF_RANGE"
    CREDIT_EXCEEDS_TARGET = "CREDIT_EXCEEDS_TARGET"

    # -- internal codes (CA-4; always HTTP 500; 3) -----------------------
    INTERNAL_ERROR = "INTERNAL_ERROR"
    CALCULATION_ERROR = "CALCULATION_ERROR"
    INVARIANT_VIOLATION = "INVARIANT_VIOLATION"
