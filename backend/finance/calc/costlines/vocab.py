"""Controlled vocabularies for cost lines, schema version 1.0 (M1-3, C1).

Every value set below is fixed by the approved sources: MP J1/J2 (field
vocabularies), MP J3 (the category-owner table), MP B6/B12 (the rule
catalogue) and the approved C0 source-reconciliation report, including
decisions U1 to U10. No value is invented and none is missing.
``rounding.mode`` and ``rounding.mode_source`` are deliberately absent:
their vocabularies are owned by ``finance.calc.money`` and are reused by
the ``Rounding`` model in ``models.py``.

The enums are ``StrEnum``, the same flavour as the M1-2 ``ErrorCode``
registry: the wire value equals the member value (CA-5: enum values are
never transformed), while model fields still require real members and
reject raw strings.

This module is data only. It performs no validation: CL-02..CL-18 are
check-time rules of the future invariants module (tasks C5/C6), and
CL-19 (persisted-run immutability) is an M2 persistence obligation.
"""

from collections.abc import Mapping
from enum import StrEnum
from types import MappingProxyType

__all__ = [
    "CATEGORY_LINE_TYPE",
    "CATEGORY_OWNER",
    "CONFIDENCE_POLICY_VERSION",
    "SCHEMA_VERSION",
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
]

#: Cost-line schema version (CP B5: J1 with J3-J5, CA-1, CA-6, CA-8).
SCHEMA_VERSION = "1.0"

#: Version of the J4 confidence policy (approved decision U9). The policy
#: itself is implemented in a later task; only the version constant is C1.
CONFIDENCE_POLICY_VERSION = "1.0"


class LineType(StrEnum):
    """J1/J2: expense, credit, income."""

    EXPENSE = "expense"
    CREDIT = "credit"
    INCOME = "income"


class Owner(StrEnum):
    """J1: the five owning engines (A3's ``input`` became ``scenario_inputs``)."""

    SCENARIO_INPUTS = "scenario_inputs"
    CURRENCY = "currency"
    CROSS_BORDER = "cross_border"
    TAX = "tax"
    MARKETPLACE = "marketplace"


class Payer(StrEnum):
    """J1/J2: seller, buyer, third_party (semantics per MP K4)."""

    SELLER = "seller"
    BUYER = "buyer"
    THIRD_PARTY = "third_party"


class PriceDependency(StrEnum):
    """J1/J2: fixed, proportional, nonlinear. Derived by the owning engine."""

    FIXED = "fixed"
    PROPORTIONAL = "proportional"
    NONLINEAR = "nonlinear"


class InputBasis(StrEnum):
    """J1/J2 allocation.input_basis: per_unit, per_order, per_shipment."""

    PER_UNIT = "per_unit"
    PER_ORDER = "per_order"
    PER_SHIPMENT = "per_shipment"


class Origin(StrEnum):
    """J1/J2: user_input, user_override, rule_computed, reference_lookup."""

    USER_INPUT = "user_input"
    USER_OVERRIDE = "user_override"
    RULE_COMPUTED = "rule_computed"
    REFERENCE_LOOKUP = "reference_lookup"


class Status(StrEnum):
    """J1/J2: ok, estimated, missing, out_of_scope."""

    OK = "ok"
    ESTIMATED = "estimated"
    MISSING = "missing"
    OUT_OF_SCOPE = "out_of_scope"


class Freshness(StrEnum):
    """J1/J2: fresh, stale, unverified, not_applicable."""

    FRESH = "fresh"
    STALE = "stale"
    UNVERIFIED = "unverified"
    NOT_APPLICABLE = "not_applicable"


class Confidence(StrEnum):
    """J1/J2: high, medium, low. Derived by the J4 policy, never by a model."""

    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class FxRateType(StrEnum):
    """J1 fx.rate_type (O-13 added customs_official; unused in the MVP)."""

    REFERENCE_MID = "reference_mid"
    BID = "bid"
    ASK = "ask"
    USER_OVERRIDE = "user_override"
    CUSTOMS_OFFICIAL = "customs_official"


class OverriddenParameter(StrEnum):
    """J1 override.overridden_parameter: amount, rate or band (O-5, CA-7)."""

    AMOUNT = "amount"
    RATE = "rate"
    BAND = "band"


class RuleType(StrEnum):
    """The B6 rule catalogue (approved decision U1: all 11 values).

    M1 implements the seven MVP types (percentage_of_base, flat_amount,
    tiered_slab, threshold_exemption, composite_sequence, valuation_basis,
    conversion_cost); the four Later values exist so typed data can be
    held before their evaluators land in M1-6.
    """

    PERCENTAGE_OF_BASE = "percentage_of_base"
    FLAT_AMOUNT = "flat_amount"
    TIERED_SLAB = "tiered_slab"
    THRESHOLD_EXEMPTION = "threshold_exemption"
    COMPOSITE_SEQUENCE = "composite_sequence"
    VALUATION_BASIS = "valuation_basis"
    CONVERSION_COST = "conversion_cost"
    PER_UNIT_AMOUNT = "per_unit_amount"
    TIERED_MARGINAL = "tiered_marginal"
    RATE_CARD = "rate_card"
    REFERENCE_MAPPING = "reference_mapping"


class VerificationStatus(StrEnum):
    """Provenance item verification states (approved decision U4).

    The same five values the rule envelope uses (MP B3): proposed,
    verified, rejected, superseded, fixture.
    """

    PROPOSED = "proposed"
    VERIFIED = "verified"
    REJECTED = "rejected"
    SUPERSEDED = "superseded"
    FIXTURE = "fixture"


#: J3 (final), traced row by row in the approved C0 report (section 5):
#: 15 categories, five owners, exactly one owner per category. (J3's table
#: governs; the "13 categories" wording in the C0 header is a stale count
#: carried over from the pre-J3 A3 vocabulary of 13, which lacked the two
#: income categories.) A credit takes the category of the expense it
#: offsets - an expense row here by construction. Where a user supplies an
#: amount for an engine-owned category, the owner stays the engine and the
#: line's origin is user_input: the table is never bypassed by origin.
#: Enforcement is CL-11 (check-time, invariants module), not this module.
CATEGORY_OWNER: Mapping[str, Owner] = MappingProxyType({
    "product_cost": Owner.SCENARIO_INPUTS,
    "packaging": Owner.SCENARIO_INPUTS,
    "other": Owner.SCENARIO_INPUTS,
    "shipping_income": Owner.SCENARIO_INPUTS,
    "other_income": Owner.SCENARIO_INPUTS,
    "freight": Owner.CROSS_BORDER,
    "insurance": Owner.CROSS_BORDER,
    "brokerage": Owner.CROSS_BORDER,
    "customs_duty": Owner.CROSS_BORDER,
    "import_tax": Owner.TAX,
    "sales_tax": Owner.TAX,
    "marketplace_fee": Owner.MARKETPLACE,
    "payment_fee": Owner.MARKETPLACE,
    "fulfilment": Owner.MARKETPLACE,
    "fx_cost": Owner.CURRENCY,
})

#: J3's "Line types" column, which binds (approved C0 clarification 2):
#: the two income categories appear only on income lines; every other
#: category appears only on expense lines and on credit lines offsetting
#: them. Enforcement (with the credit exception) is CL-11/CL-13/CL-14 in
#: the future invariants module; this table is the data those checks read.
CATEGORY_LINE_TYPE: Mapping[str, LineType] = MappingProxyType({
    "product_cost": LineType.EXPENSE,
    "packaging": LineType.EXPENSE,
    "other": LineType.EXPENSE,
    "shipping_income": LineType.INCOME,
    "other_income": LineType.INCOME,
    "freight": LineType.EXPENSE,
    "insurance": LineType.EXPENSE,
    "brokerage": LineType.EXPENSE,
    "customs_duty": LineType.EXPENSE,
    "import_tax": LineType.EXPENSE,
    "sales_tax": LineType.EXPENSE,
    "marketplace_fee": LineType.EXPENSE,
    "payment_fee": LineType.EXPENSE,
    "fulfilment": LineType.EXPENSE,
    "fx_cost": LineType.EXPENSE,
})
