"""Cost-line models, schema version 1.0 (M1-3 costlines, task C1).

This module implements the model layer of the J1 cost-line schema exactly
as reconciled in the approved C0 source-reconciliation report: one
``CostLine`` dataclass with the 30 J1 fields in J1 order, plus the twelve
nested models (Allocation, OriginalAmount, ConvertedAmount, Rounding, Fx,
Calculation, RuleRef, Offsets, StatusReason, LineWarning, Override,
ProvenanceItem). Every field type and nullability follows the C0 report;
nothing is invented and nothing is dropped.

What construction enforces
--------------------------
* Exact Python types. Money and rate fields are ``decimal.Decimal``:
  ``float``, ``int``, ``str`` and ``bool`` are rejected. Enum fields
  require members of their enums. ``fx.inverted`` is ``bool`` and never
  ``int``. Integer fields reject ``bool``. String fields reject
  non-strings. Timestamps are timezone-aware ``datetime`` in UTC
  (decision D9); provenance effective dates are ``datetime.date``, never
  ``datetime`` (the C0 report pins them as dates).
* Decimal finiteness: ``NaN`` and (signed) ``Infinity`` are rejected.
* The field constraints pinned by J1 and the C0 report: schema_version is
  exactly ``"1.0"``; sequence >= 1; units_in_basis >= 1 (decision U8);
  minor_units >= 0; label <= 120 characters; notes <= 500 characters;
  component_key matches ``^[a-z][a-z0-9_.]*$``; trust_tier (U2),
  provenance item_type (U3) and fx.pair (U10) are non-empty strings.
* Deep immutability: the tuple fields (depends_on, input_refs, includes,
  warnings, provenance) are defensively copied to tuples - the first
  four are optional per the approved C0 field table and default to
  empty tuples, while an explicitly supplied collection is copied and
  validated exactly as before; ``calculation.parameters_used`` is
  defensively copied into a fresh read-only ``MappingProxyType``
  (decision U6), never a view over caller state. All models are frozen
  dataclasses with ``__slots__``; ``CostLine`` takes keyword-only
  arguments (Python 3.10+) so those four defaults can sit inside the
  fixed J1 field order without giving any later required field a
  default.

What construction deliberately does NOT enforce
-----------------------------------------------
The cross-field invariants CL-02..CL-18 (sign, cap and scale of amounts,
currency existence, FX consistency, presence rules per origin, category
ownership, uniqueness, credit caps, acyclicity, includes) belong to the
invariants module of later tasks, and the J4 confidence policy to its
own task. A line that violates them is therefore constructible here, so
every invariant keeps a failing example, as the M1-3 gate requires.
Money's input grammar (at most 6 fractional digits, the 10^12 magnitude
cap and the other approved input restrictions) binds user-entered
amounts - ``allocation.input_amount`` first among them, a user-entered
amount in the original currency - and is enforced by
``money.parse_decimal`` at the input boundary; that boundary check is
an explicit implementation obligation of the later input task, not of
C1. This module adds no Money parsing or validation of its own, and
construction here never re-applies the input-scale restrictions to
computed, unrounded Decimals (approved amendment: the input scale limit
does not apply to unrounded values).

CL-19 (a persisted run is immutable; a correction creates a new run with
``parent_run_id``) is an M2 persistence obligation. Nothing in this
module claims to satisfy it; the deep-immutability tests document only
the model-level precondition.
"""

import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from types import MappingProxyType

from ..errors import ErrorCode
from ..money import ModeSource, RoundingMode

from .vocab import (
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


# ---------------------------------------------------------------------------
# Construction-time checks. TypeError marks a wrong Python type; ValueError
# marks a value constraint. They are module-private on purpose: the public
# surface of C1 is the models themselves.
# ---------------------------------------------------------------------------

_COMPONENT_KEY_RE = re.compile(r"[a-z][a-z0-9_.]*")


def _check_str(value, name, *, non_empty=False, max_chars=None):
    if not isinstance(value, str):
        raise TypeError(f"{name} must be str, got {type(value).__name__}")
    if non_empty and not value:
        raise ValueError(f"{name} must be a non-empty string")
    if max_chars is not None and len(value) > max_chars:
        raise ValueError(
            f"{name} must be at most {max_chars} characters, got {len(value)}"
        )


def _check_optional_str(value, name, *, max_chars=None):
    if value is None:
        return
    _check_str(value, name, max_chars=max_chars)


def _check_decimal(value, name):
    if isinstance(value, bool) or not isinstance(value, Decimal):
        raise TypeError(
            f"{name} must be decimal.Decimal, got {type(value).__name__}"
        )
    if not value.is_finite():
        raise ValueError(f"{name} must be a finite Decimal, got {value}")


def _check_optional_decimal(value, name):
    if value is None:
        return
    _check_decimal(value, name)


def _check_int(value, name, *, minimum=None):
    if isinstance(value, bool) or not isinstance(value, int):
        raise TypeError(f"{name} must be int, got {type(value).__name__}")
    if minimum is not None and value < minimum:
        raise ValueError(f"{name} must be >= {minimum}, got {value}")


def _check_bool(value, name):
    if not isinstance(value, bool):
        raise TypeError(f"{name} must be bool, got {type(value).__name__}")


def _check_enum(value, name, enum_type):
    if not isinstance(value, enum_type):
        raise TypeError(
            f"{name} must be a {enum_type.__name__} member, "
            f"got {type(value).__name__}"
        )


def _check_optional_enum(value, name, enum_type):
    if value is None:
        return
    _check_enum(value, name, enum_type)


def _check_instance(value, name, model_type):
    if not isinstance(value, model_type):
        raise TypeError(
            f"{name} must be {model_type.__name__}, got {type(value).__name__}"
        )


def _check_optional_instance(value, name, model_type):
    if value is None:
        return
    _check_instance(value, name, model_type)


def _check_utc_datetime(value, name):
    if not isinstance(value, datetime):
        raise TypeError(
            f"{name} must be datetime.datetime, got {type(value).__name__}"
        )
    offset = value.utcoffset()
    if offset is None:
        raise ValueError(f"{name} must be timezone-aware")
    if offset != timedelta(0):
        raise ValueError(f"{name} must be UTC (utcoffset 0), got {offset}")


def _check_optional_utc_datetime(value, name):
    if value is None:
        return
    _check_utc_datetime(value, name)


def _check_date(value, name):
    # Provenance effective ranges are dates, not timestamps (C0 report, section 1).
    if isinstance(value, datetime) or not isinstance(value, date):
        raise TypeError(f"{name} must be datetime.date, got {type(value).__name__}")


def _check_optional_date(value, name):
    if value is None:
        return
    _check_date(value, name)


def _str_tuple(value, name):
    if isinstance(value, (str, bytes, Mapping)) or not isinstance(value, Iterable):
        raise TypeError(
            f"{name} must be an iterable of str, got {type(value).__name__}"
        )
    items = tuple(value)
    for index, item in enumerate(items):
        if not isinstance(item, str):
            raise TypeError(
                f"{name}[{index}] must be str, got {type(item).__name__}"
            )
    return items


def _model_tuple(value, name, model_type):
    if isinstance(value, (str, bytes, Mapping)) or not isinstance(value, Iterable):
        raise TypeError(
            f"{name} must be an iterable of {model_type.__name__}, "
            f"got {type(value).__name__}"
        )
    items = tuple(value)
    for index, item in enumerate(items):
        if not isinstance(item, model_type):
            raise TypeError(
                f"{name}[{index}] must be {model_type.__name__}, "
                f"got {type(item).__name__}"
            )
    return items


def _freeze_str_mapping(value, name):
    if not isinstance(value, Mapping):
        raise TypeError(
            f"{name} must be a Mapping of str to str, got {type(value).__name__}"
        )
    frozen = {}
    for key, item in value.items():
        if not isinstance(key, str):
            raise TypeError(f"{name} keys must be str, got {type(key).__name__}")
        if not isinstance(item, str):
            raise TypeError(
                f"{name}[{key!r}] must be str, got {type(item).__name__}"
            )
        frozen[key] = item
    return MappingProxyType(frozen)


# ---------------------------------------------------------------------------
# Nested models (J1). Field names, order, types and nullability follow the
# approved C0 reconciliation of J1 (and A3 where J1 refers to it).
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class Allocation:
    """J1 ``allocation``: how the entered amount is allocated to this line.

    ``input_amount`` is the user-entered amount in the original currency
    (the currency the cost arises in, never the run's calculation
    currency); it is nullable (J1). Its relation to origin/status is
    not stated by J1 and is not enforced here (C0 open point D8).

    Input-validation boundary (C1 correction, stated explicitly):
    because ``input_amount`` is user-entered, the full Money input
    grammar - at most 6 fractional digits, the 10^12 magnitude cap and
    the other approved input restrictions - applies to it and must be
    enforced where such a value enters the system
    (``money.parse_decimal`` at the input boundary). That enforcement
    is an explicit implementation obligation of the later input task,
    not of C1: this model deliberately adds no Money parsing or
    validation and only requires a finite ``Decimal``. Conversely,
    construction here never re-applies input-scale restrictions to
    internally computed, unrounded Decimal values (see the module
    docstring).
    """

    input_basis: InputBasis
    units_in_basis: int
    input_amount: Decimal | None

    def __post_init__(self) -> None:
        _check_enum(self.input_basis, "allocation.input_basis", InputBasis)
        _check_int(self.units_in_basis, "allocation.units_in_basis", minimum=1)
        _check_optional_decimal(self.input_amount, "allocation.input_amount")


@dataclass(frozen=True, slots=True)
class OriginalAmount:
    """J1 ``original``: the amount in the currency the cost arises in."""

    amount: Decimal | None
    unrounded_amount: Decimal | None
    currency: str

    def __post_init__(self) -> None:
        _check_optional_decimal(self.amount, "original.amount")
        _check_optional_decimal(self.unrounded_amount, "original.unrounded_amount")
        _check_str(self.currency, "original.currency")


@dataclass(frozen=True, slots=True)
class ConvertedAmount:
    """J1 ``converted``: the amount in the run's calculation currency."""

    amount: Decimal | None
    unrounded_amount: Decimal | None
    currency: str

    def __post_init__(self) -> None:
        _check_optional_decimal(self.amount, "converted.amount")
        _check_optional_decimal(self.unrounded_amount, "converted.unrounded_amount")
        _check_str(self.currency, "converted.currency")


@dataclass(frozen=True, slots=True)
class Rounding:
    """J1 ``rounding``: the policy actually applied to ``converted.amount``.

    ``mode`` and ``mode_source`` reuse the money package's vocabularies;
    there is no costlines-side rounding enum. Precedence consistency of
    ``mode_source`` is CL-08 (check-time).
    """

    mode: RoundingMode
    minor_units: int
    mode_source: ModeSource

    def __post_init__(self) -> None:
        _check_enum(self.mode, "rounding.mode", RoundingMode)
        _check_int(self.minor_units, "rounding.minor_units", minimum=0)
        _check_enum(self.mode_source, "rounding.mode_source", ModeSource)


@dataclass(frozen=True, slots=True)
class Fx:
    """J1 ``fx``: the observation behind a currency conversion.

    ``pair`` is a non-empty string with no invented format (decision U10).
    ``stored_rate`` and ``rate_applied`` are finite Decimals; positivity
    and the inversion relation are CL-05 (check-time), as is the presence
    rule (fx iff the currencies differ). ``inverted`` is a real ``bool``,
    never an ``int``.
    """

    pair: str
    stored_rate: Decimal
    rate_applied: Decimal
    inverted: bool
    rate_type: FxRateType
    observed_at: datetime
    retrieved_at: datetime
    source_id: str
    reference_id: str

    def __post_init__(self) -> None:
        _check_str(self.pair, "fx.pair", non_empty=True)
        _check_decimal(self.stored_rate, "fx.stored_rate")
        _check_decimal(self.rate_applied, "fx.rate_applied")
        _check_bool(self.inverted, "fx.inverted")
        _check_enum(self.rate_type, "fx.rate_type", FxRateType)
        _check_utc_datetime(self.observed_at, "fx.observed_at")
        _check_utc_datetime(self.retrieved_at, "fx.retrieved_at")
        _check_str(self.source_id, "fx.source_id")
        _check_str(self.reference_id, "fx.reference_id")


@dataclass(frozen=True, slots=True)
class RuleRef:
    """J1 ``rule_ref``: {rule_id, rule_key, version}; ``version`` is an int."""

    rule_id: str
    rule_key: str
    version: int

    def __post_init__(self) -> None:
        _check_str(self.rule_id, "rule_ref.rule_id")
        _check_str(self.rule_key, "rule_ref.rule_key")
        _check_int(self.version, "rule_ref.version")


@dataclass(frozen=True, slots=True)
class Offsets:
    """J1 ``offsets`` (CA-8): the expense a credit offsets.

    Both fields are required whenever the object is present; J1/CA-8
    superseded A3's optional ``component_key``.
    """

    category: str
    component_key: str

    def __post_init__(self) -> None:
        _check_str(self.category, "offsets.category")
        _check_str(self.component_key, "offsets.component_key")


@dataclass(frozen=True, slots=True)
class StatusReason:
    """J1 ``status_reason``: {code, detail, required_input?}.

    ``code`` is an ``ErrorCode`` member of the M1-2 registry. Restricting
    it to the status-reason family is registry-integration work for the
    invariants tasks, not a model-construction rule.
    """

    code: ErrorCode
    detail: str
    required_input: str | None

    def __post_init__(self) -> None:
        _check_enum(self.code, "status_reason.code", ErrorCode)
        _check_str(self.detail, "status_reason.detail")
        _check_optional_str(self.required_input, "status_reason.required_input")


@dataclass(frozen=True, slots=True)
class LineWarning:
    """J1 ``warnings`` item: {code, message}; ``code`` from the M1-2 registry."""

    code: ErrorCode
    message: str

    def __post_init__(self) -> None:
        _check_enum(self.code, "warnings[].code", ErrorCode)
        _check_str(self.message, "warnings[].message")


@dataclass(frozen=True, slots=True)
class ProvenanceItem:
    """One J1/A3 provenance item: the eleven approved fields.

    ``effective_from``/``effective_to`` are dates (half-open range; null
    ``effective_to`` means open-ended); CL-10 checks the range against
    the run's as_of. ``retrieved_at``/``verified_at`` are nullable UTC
    timestamps. ``item_type`` (U3) and ``trust_tier`` (U2) are non-empty
    strings; their controlled vocabularies arrive with M1-5 refdata.
    ``verification_status`` reuses the five rule-envelope values (U4).
    """

    item_type: str
    item_id: str
    version: int
    source_id: str
    source_name: str
    trust_tier: str
    effective_from: date
    effective_to: date | None
    retrieved_at: datetime | None
    verified_at: datetime | None
    verification_status: VerificationStatus

    def __post_init__(self) -> None:
        _check_str(self.item_type, "provenance.item_type", non_empty=True)
        _check_str(self.item_id, "provenance.item_id")
        _check_int(self.version, "provenance.version")
        _check_str(self.source_id, "provenance.source_id")
        _check_str(self.source_name, "provenance.source_name")
        _check_str(self.trust_tier, "provenance.trust_tier", non_empty=True)
        _check_date(self.effective_from, "provenance.effective_from")
        _check_optional_date(self.effective_to, "provenance.effective_to")
        _check_optional_utc_datetime(self.retrieved_at, "provenance.retrieved_at")
        _check_optional_utc_datetime(self.verified_at, "provenance.verified_at")
        _check_enum(
            self.verification_status,
            "provenance.verification_status",
            VerificationStatus,
        )


@dataclass(frozen=True, slots=True)
class Calculation:
    """J1 ``calculation``: how a rule-computed line was computed.

    ``base_amount`` is the unrounded base and is stored exactly as
    computed, never quantized. ``parameters_used`` is a read-only
    ``Mapping[str, str]`` backed by a defensive copy (decision U6).
    ``rule_type`` carries all 11 catalogue values (decision U1); which of
    them the MVP implements is not a model concern.
    """

    rule_type: RuleType
    base_ref: str
    base_amount: Decimal
    base_currency: str
    parameters_used: Mapping[str, str]
    trace: str

    def __post_init__(self) -> None:
        _check_enum(self.rule_type, "calculation.rule_type", RuleType)
        _check_str(self.base_ref, "calculation.base_ref")
        _check_decimal(self.base_amount, "calculation.base_amount")
        _check_str(self.base_currency, "calculation.base_currency")
        object.__setattr__(
            self,
            "parameters_used",
            _freeze_str_mapping(
                self.parameters_used, "calculation.parameters_used"
            ),
        )
        _check_str(self.trace, "calculation.trace")


@dataclass(frozen=True, slots=True)
class Override:
    """J1 ``override``: what a user override replaced (six fields).

    ``computed_parameter_value`` is a Decimal and ``computed_rule_ref``
    reuses ``RuleRef`` (decision U7). Whether an override is allowed on a
    line is CL-17/CA-7 territory, not model construction.
    """

    overridden_parameter: OverriddenParameter
    computed_parameter_value: Decimal
    computed_amount: Decimal
    computed_rule_ref: RuleRef
    reason: str | None
    entered_at: datetime

    def __post_init__(self) -> None:
        _check_enum(
            self.overridden_parameter,
            "override.overridden_parameter",
            OverriddenParameter,
        )
        _check_decimal(
            self.computed_parameter_value, "override.computed_parameter_value"
        )
        _check_decimal(self.computed_amount, "override.computed_amount")
        _check_instance(self.computed_rule_ref, "override.computed_rule_ref", RuleRef)
        _check_optional_str(self.reason, "override.reason")
        _check_utc_datetime(self.entered_at, "override.entered_at")


# ---------------------------------------------------------------------------
# CostLine: the 30 J1 fields, in J1 order (approved C0 report, section 2).
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True, kw_only=True)
class CostLine:
    """One cost line of a run, schema version 1.0 (J1).

    The four collection fields the approved C0 report marks optional
    (``depends_on``, ``input_refs``, ``includes``, ``warnings``) default
    to empty tuples; every other field - ``provenance`` included - must
    still be passed. Construction is keyword-only: the first defaulted
    field (``depends_on``, field 5 of 30) precedes required fields in
    the fixed J1 order, and Python dataclasses permit that only for
    keyword-only fields (Python 3.10+; see the package docstring). A
    supplied collection, default or not, is defensively copied and
    validated identically.

    Construction enforces the model-layer constraints only (see the
    module docstring). Presence rules tied to origin (CL-09), category
    ownership (CL-11), credit shape (CL-13/CL-14) and the rest of
    CL-02..CL-18 are check-time rules of the future invariants module,
    so this dataclass accepts, for example, a ``user_override`` line
    without an ``override`` object. CL-19 is an M2 persistence
    obligation; this class is immutable in memory only. It is not
    hashable, because ``parameters_used`` is a mapping.
    """

    schema_version: str
    line_id: str
    sequence: int
    component_key: str
    depends_on: tuple[str, ...] = ()
    input_refs: tuple[str, ...] = ()
    includes: tuple[str, ...] = ()
    line_type: LineType
    category: str
    label: str
    owner_engine: Owner
    payer: Payer
    price_dependency: PriceDependency | None
    offsets: Offsets | None
    allocation: Allocation
    original: OriginalAmount
    converted: ConvertedAmount
    rounding: Rounding | None
    fx: Fx | None
    calculation: Calculation | None
    rule_ref: RuleRef | None
    origin: Origin
    status: Status
    status_reason: StatusReason | None
    freshness: Freshness
    confidence: Confidence | None
    warnings: tuple[LineWarning, ...] = ()
    override: Override | None
    provenance: tuple[ProvenanceItem, ...]
    notes: str | None

    def __post_init__(self) -> None:
        _check_str(self.schema_version, "schema_version")
        if self.schema_version != SCHEMA_VERSION:
            raise ValueError(
                f"schema_version must be {SCHEMA_VERSION!r}, "
                f"got {self.schema_version!r}"
            )
        _check_str(self.line_id, "line_id")
        _check_int(self.sequence, "sequence", minimum=1)
        _check_str(self.component_key, "component_key")
        if not _COMPONENT_KEY_RE.fullmatch(self.component_key):
            raise ValueError(
                f"component_key must match ^[a-z][a-z0-9_.]*$, "
                f"got {self.component_key!r}"
            )
        object.__setattr__(self, "depends_on", _str_tuple(self.depends_on, "depends_on"))
        object.__setattr__(self, "input_refs", _str_tuple(self.input_refs, "input_refs"))
        object.__setattr__(self, "includes", _str_tuple(self.includes, "includes"))
        _check_enum(self.line_type, "line_type", LineType)
        _check_str(self.category, "category")
        _check_str(self.label, "label", max_chars=120)
        _check_enum(self.owner_engine, "owner_engine", Owner)
        _check_enum(self.payer, "payer", Payer)
        _check_optional_enum(self.price_dependency, "price_dependency", PriceDependency)
        _check_optional_instance(self.offsets, "offsets", Offsets)
        _check_instance(self.allocation, "allocation", Allocation)
        _check_instance(self.original, "original", OriginalAmount)
        _check_instance(self.converted, "converted", ConvertedAmount)
        _check_optional_instance(self.rounding, "rounding", Rounding)
        _check_optional_instance(self.fx, "fx", Fx)
        _check_optional_instance(self.calculation, "calculation", Calculation)
        _check_optional_instance(self.rule_ref, "rule_ref", RuleRef)
        _check_enum(self.origin, "origin", Origin)
        _check_enum(self.status, "status", Status)
        _check_optional_instance(self.status_reason, "status_reason", StatusReason)
        _check_enum(self.freshness, "freshness", Freshness)
        _check_optional_enum(self.confidence, "confidence", Confidence)
        object.__setattr__(
            self, "warnings", _model_tuple(self.warnings, "warnings", LineWarning)
        )
        _check_optional_instance(self.override, "override", Override)
        object.__setattr__(
            self,
            "provenance",
            _model_tuple(self.provenance, "provenance", ProvenanceItem),
        )
        _check_optional_str(self.notes, "notes", max_chars=500)
