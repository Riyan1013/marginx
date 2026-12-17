"""Model tests for the costlines package (M1-3, C1).

Coverage, per the approved C1 scope:

* the J1 inventory: the 30 CostLine fields in J1 order with their exact
  types, and the twelve nested models with their exact fields;
* construction with valid values, including a full rule-computed line, a
  minimal user-input line, a credit line and an income line;
* type rejection (float/int/str/bool for Decimal fields, raw strings for
  enum fields, bool for int fields, int for the bool field, dicts where
  models are required, non-iterables and plain strings for tuple fields);
* Decimal finiteness (NaN and Infinity rejected) and exact preservation
  of unrounded values (no quantization, no input-scale limit);
* required versus nullable fields, and the J1 field constraints
  (schema version, minimums, lengths, the component_key pattern, the
  non-empty strings of decisions U2/U3/U10);
* UTC timestamps and the date-versus-datetime discipline;
* deep immutability: frozen fields, no new attributes (slots), defensive
  copies, read-only parameters_used;
* the C1-correction defaults: the four optional collections
  (depends_on, input_refs, includes, warnings) default to empty tuples
  when omitted, no other field gains a default, and explicitly
  supplied collections are still defensively copied and validated;
* compatibility with the money vocabularies (RoundingMode, ModeSource)
  and the M1-2 error registry (ErrorCode).

The cross-field invariants CL-02..CL-18 and the J4 confidence policy are
NOT tested here: they are later tasks. A few tests construct lines that
violate them on purpose, to document that the model layer keeps every
invariant's failing example constructible, as the M1-3 gate requires.
"""

import dataclasses
from collections.abc import Mapping
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest

from finance.calc.costlines.models import (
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
from finance.calc.costlines.vocab import (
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
from finance.calc.errors import ErrorCode
from finance.calc.money import ModeSource, RoundingMode

UTC = timezone.utc

# The money package owns the rounding vocabularies. The costlines models
# only require real members, so these tests take any member and never pin
# the real member names.
ROUNDING_MODE = next(iter(RoundingMode))
MODE_SOURCE = next(iter(ModeSource))


def utc_datetime(
    year: int = 2026, month: int = 1, day: int = 15, hour: int = 12, minute: int = 0
) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=UTC)


# ---------------------------------------------------------------------------
# J1 inventory: the 30 CostLine fields in J1 order, and the nested models.
# ---------------------------------------------------------------------------

COSTLINE_FIELDS = (
    "schema_version",
    "line_id",
    "sequence",
    "component_key",
    "depends_on",
    "input_refs",
    "includes",
    "line_type",
    "category",
    "label",
    "owner_engine",
    "payer",
    "price_dependency",
    "offsets",
    "allocation",
    "original",
    "converted",
    "rounding",
    "fx",
    "calculation",
    "rule_ref",
    "origin",
    "status",
    "status_reason",
    "freshness",
    "confidence",
    "warnings",
    "override",
    "provenance",
    "notes",
)

COSTLINE_TYPES = {
    "schema_version": str,
    "line_id": str,
    "sequence": int,
    "component_key": str,
    "depends_on": tuple[str, ...],
    "input_refs": tuple[str, ...],
    "includes": tuple[str, ...],
    "line_type": LineType,
    "category": str,
    "label": str,
    "owner_engine": Owner,
    "payer": Payer,
    "price_dependency": PriceDependency | None,
    "offsets": Offsets | None,
    "allocation": Allocation,
    "original": OriginalAmount,
    "converted": ConvertedAmount,
    "rounding": Rounding | None,
    "fx": Fx | None,
    "calculation": Calculation | None,
    "rule_ref": RuleRef | None,
    "origin": Origin,
    "status": Status,
    "status_reason": StatusReason | None,
    "freshness": Freshness,
    "confidence": Confidence | None,
    "warnings": tuple[LineWarning, ...],
    "override": Override | None,
    "provenance": tuple[ProvenanceItem, ...],
    "notes": str | None,
}

# The four collection fields the approved C0 report (section 2) marks
# Required = No. They are the only CostLine fields with defaults (()
# each); every other field, provenance included, must still be passed.
OPTIONAL_COLLECTIONS = ("depends_on", "input_refs", "includes", "warnings")

NESTED_FIELDS = {
    Allocation: ("input_basis", "units_in_basis", "input_amount"),
    OriginalAmount: ("amount", "unrounded_amount", "currency"),
    ConvertedAmount: ("amount", "unrounded_amount", "currency"),
    Rounding: ("mode", "minor_units", "mode_source"),
    Fx: (
        "pair",
        "stored_rate",
        "rate_applied",
        "inverted",
        "rate_type",
        "observed_at",
        "retrieved_at",
        "source_id",
        "reference_id",
    ),
    Calculation: (
        "rule_type",
        "base_ref",
        "base_amount",
        "base_currency",
        "parameters_used",
        "trace",
    ),
    RuleRef: ("rule_id", "rule_key", "version"),
    Offsets: ("category", "component_key"),
    StatusReason: ("code", "detail", "required_input"),
    LineWarning: ("code", "message"),
    Override: (
        "overridden_parameter",
        "computed_parameter_value",
        "computed_amount",
        "computed_rule_ref",
        "reason",
        "entered_at",
    ),
    ProvenanceItem: (
        "item_type",
        "item_id",
        "version",
        "source_id",
        "source_name",
        "trust_tier",
        "effective_from",
        "effective_to",
        "retrieved_at",
        "verified_at",
        "verification_status",
    ),
}

ALL_MODELS = (
    CostLine,
    Allocation,
    OriginalAmount,
    ConvertedAmount,
    Rounding,
    Fx,
    Calculation,
    RuleRef,
    Offsets,
    StatusReason,
    LineWarning,
    Override,
    ProvenanceItem,
)


# ---------------------------------------------------------------------------
# Builders. Values follow golden GS-IN-US-01 (MP Section C) where a golden
# line exists, so the test data stays realistic.
# ---------------------------------------------------------------------------


def make_allocation(**overrides) -> Allocation:
    values = dict(
        input_basis=InputBasis.PER_UNIT,
        units_in_basis=1,
        input_amount=Decimal("9.00"),
    )
    values.update(overrides)
    return Allocation(**values)


def make_original(**overrides) -> OriginalAmount:
    values = dict(
        amount=Decimal("9.00"),
        unrounded_amount=Decimal("9.00"),
        currency="USD",
    )
    values.update(overrides)
    return OriginalAmount(**values)


def make_converted(**overrides) -> ConvertedAmount:
    values = dict(
        amount=Decimal("765.00"),
        unrounded_amount=Decimal("765.00"),
        currency="INR",
    )
    values.update(overrides)
    return ConvertedAmount(**values)


def make_rounding(**overrides) -> Rounding:
    values = dict(mode=ROUNDING_MODE, minor_units=2, mode_source=MODE_SOURCE)
    values.update(overrides)
    return Rounding(**values)


def make_fx(**overrides) -> Fx:
    values = dict(
        pair="USD/INR",
        stored_rate=Decimal("85.0000000000"),
        rate_applied=Decimal("85.0000000000"),
        inverted=False,
        rate_type=FxRateType.REFERENCE_MID,
        observed_at=utc_datetime(),
        retrieved_at=utc_datetime(minute=5),
        source_id="fixture-fx-01",
        reference_id="fxr_fix_0001",
    )
    values.update(overrides)
    return Fx(**values)


def make_rule_ref(**overrides) -> RuleRef:
    values = dict(
        rule_id="rule_000042",
        rule_key="fix.mkt.fixturemart.referral.apparel",
        version=1,
    )
    values.update(overrides)
    return RuleRef(**values)


def make_offsets(**overrides) -> Offsets:
    values = dict(
        category="marketplace_fee", component_key="marketplace.referral"
    )
    values.update(overrides)
    return Offsets(**values)


def make_status_reason(**overrides) -> StatusReason:
    values = dict(
        code=ErrorCode.MISSING_INPUT,
        detail="Required input hs_code is absent.",
        required_input="hs_code",
    )
    values.update(overrides)
    return StatusReason(**values)


def make_warning(**overrides) -> LineWarning:
    values = dict(
        code=ErrorCode.RULE_UNVERIFIED,
        message="Value rests on unverified rule data.",
    )
    values.update(overrides)
    return LineWarning(**values)


def make_provenance_item(**overrides) -> ProvenanceItem:
    values = dict(
        item_type="rule",
        item_id="fix.mkt.fixturemart.referral.apparel",
        version=1,
        source_id="fixture-mkt-01",
        source_name="Fixture marketplace fee schedule",
        trust_tier="fixture",
        effective_from=date(2025, 1, 1),
        effective_to=None,
        retrieved_at=utc_datetime(),
        verified_at=None,
        verification_status=VerificationStatus.FIXTURE,
    )
    values.update(overrides)
    return ProvenanceItem(**values)


def make_calculation(**overrides) -> Calculation:
    values = dict(
        rule_type=RuleType.PERCENTAGE_OF_BASE,
        base_ref="selling_price",
        base_amount=Decimal("60.00"),
        base_currency="USD",
        parameters_used={"rate": "0.15"},
        trace="15% of selling_price 60.00 USD",
    )
    values.update(overrides)
    return Calculation(**values)


def make_override(**overrides) -> Override:
    values = dict(
        overridden_parameter=OverriddenParameter.RATE,
        computed_parameter_value=Decimal("0.015"),
        computed_amount=Decimal("76.50"),
        computed_rule_ref=make_rule_ref(),
        reason="Negotiated conversion terms",
        entered_at=utc_datetime(),
    )
    values.update(overrides)
    return Override(**values)


def make_cost_line(**overrides) -> CostLine:
    """A full rule-computed expense line (the shape of golden line 5)."""
    values = dict(
        schema_version="1.0",
        line_id="ln_0005",
        sequence=5,
        component_key="marketplace.referral",
        depends_on=(),
        input_refs=(),
        includes=(),
        line_type=LineType.EXPENSE,
        category="marketplace_fee",
        label="Marketplace referral fee",
        owner_engine=Owner.MARKETPLACE,
        payer=Payer.SELLER,
        price_dependency=PriceDependency.PROPORTIONAL,
        offsets=None,
        allocation=make_allocation(input_amount=None),
        original=make_original(),
        converted=make_converted(),
        rounding=make_rounding(),
        fx=make_fx(),
        calculation=make_calculation(),
        rule_ref=make_rule_ref(),
        origin=Origin.RULE_COMPUTED,
        status=Status.ESTIMATED,
        status_reason=None,
        freshness=Freshness.FRESH,
        confidence=Confidence.LOW,
        warnings=(make_warning(),),
        override=None,
        provenance=(make_provenance_item(),),
        notes=None,
    )
    values.update(overrides)
    return CostLine(**values)


def make_user_cost_line(**overrides) -> CostLine:
    """A minimal user-input expense line (the shape of golden line 1)."""
    values = dict(
        schema_version="1.0",
        line_id="ln_0001",
        sequence=1,
        component_key="product.cost",
        depends_on=(),
        input_refs=("product_cost",),
        includes=(),
        line_type=LineType.EXPENSE,
        category="product_cost",
        label="Product cost",
        owner_engine=Owner.SCENARIO_INPUTS,
        payer=Payer.SELLER,
        price_dependency=PriceDependency.FIXED,
        offsets=None,
        allocation=make_allocation(input_amount=Decimal("900.00")),
        original=make_original(
            amount=Decimal("900.00"), unrounded_amount=Decimal("900.00"), currency="INR"
        ),
        converted=make_converted(
            amount=Decimal("900.00"), unrounded_amount=Decimal("900.00")
        ),
        rounding=make_rounding(),
        fx=None,
        calculation=None,
        rule_ref=None,
        origin=Origin.USER_INPUT,
        status=Status.OK,
        status_reason=None,
        freshness=Freshness.NOT_APPLICABLE,
        confidence=Confidence.HIGH,
        warnings=(),
        override=None,
        provenance=(),
        notes=None,
    )
    values.update(overrides)
    return CostLine(**values)


def make_cost_line_omitting(*omitted, **overrides) -> CostLine:
    """A minimal user-input line with the named fields left out entirely.

    Omitting a field proves it has a default; ``overrides`` are applied
    after the omission, so the builder also serves mixed cases.
    """
    values = dict(
        schema_version="1.0",
        line_id="ln_0001",
        sequence=1,
        component_key="product.cost",
        depends_on=(),
        input_refs=("product_cost",),
        includes=(),
        line_type=LineType.EXPENSE,
        category="product_cost",
        label="Product cost",
        owner_engine=Owner.SCENARIO_INPUTS,
        payer=Payer.SELLER,
        price_dependency=PriceDependency.FIXED,
        offsets=None,
        allocation=make_allocation(input_amount=Decimal("900.00")),
        original=make_original(
            amount=Decimal("900.00"), unrounded_amount=Decimal("900.00"), currency="INR"
        ),
        converted=make_converted(
            amount=Decimal("900.00"), unrounded_amount=Decimal("900.00")
        ),
        rounding=make_rounding(),
        fx=None,
        calculation=None,
        rule_ref=None,
        origin=Origin.USER_INPUT,
        status=Status.OK,
        status_reason=None,
        freshness=Freshness.NOT_APPLICABLE,
        confidence=Confidence.HIGH,
        warnings=(),
        override=None,
        provenance=(),
        notes=None,
    )
    for field in omitted:
        del values[field]
    values.update(overrides)
    return CostLine(**values)


def _sample_instances():
    return [
        make_cost_line(),
        make_allocation(),
        make_original(),
        make_converted(),
        make_rounding(),
        make_fx(),
        make_calculation(),
        make_rule_ref(),
        make_offsets(),
        make_status_reason(),
        make_warning(),
        make_override(),
        make_provenance_item(),
    ]


# ---------------------------------------------------------------------------
# J1 inventory
# ---------------------------------------------------------------------------


class TestJ1Inventory:
    def test_costline_has_the_thirty_j1_fields(self):
        assert len(dataclasses.fields(CostLine)) == 30

    def test_costline_field_order_matches_j1(self):
        assert tuple(f.name for f in dataclasses.fields(CostLine)) == COSTLINE_FIELDS

    def test_costline_field_types(self):
        assert {f.name: f.type for f in dataclasses.fields(CostLine)} == COSTLINE_TYPES

    @pytest.mark.parametrize("model", NESTED_FIELDS, ids=lambda m: m.__name__)
    def test_nested_field_order_matches_j1(self, model):
        assert tuple(f.name for f in dataclasses.fields(model)) == NESTED_FIELDS[model]

    def test_thirteen_model_classes(self):
        # CostLine plus the twelve nested models of the approved C0
        # inventory (section 3): 13 classes in total.
        assert len(ALL_MODELS) == 13
        assert set(NESTED_FIELDS) == set(ALL_MODELS) - {CostLine}

    @pytest.mark.parametrize("model", ALL_MODELS, ids=lambda m: m.__name__)
    def test_every_model_is_frozen_and_slotted(self, model):
        assert dataclasses.is_dataclass(model)
        assert model.__dataclass_params__.frozen
        assert tuple(model.__slots__) == NESTED_FIELDS.get(model, COSTLINE_FIELDS)


# ---------------------------------------------------------------------------
# Construction with valid values
# ---------------------------------------------------------------------------


class TestConstruction:
    def test_full_rule_computed_line(self):
        line = make_cost_line()
        assert line.schema_version == "1.0"
        assert line.line_type is LineType.EXPENSE
        assert line.origin is Origin.RULE_COMPUTED
        assert line.allocation.units_in_basis == 1
        assert line.original.amount == Decimal("9.00")
        assert line.converted.currency == "INR"
        assert line.fx.pair == "USD/INR"
        assert line.calculation.rule_type is RuleType.PERCENTAGE_OF_BASE
        assert line.rule_ref.version == 1
        assert line.provenance[0].verification_status is VerificationStatus.FIXTURE
        assert line.warnings[0].code is ErrorCode.RULE_UNVERIFIED

    def test_minimal_user_input_line(self):
        line = make_user_cost_line()
        assert line.origin is Origin.USER_INPUT
        assert line.fx is None
        assert line.calculation is None
        assert line.rule_ref is None
        assert line.override is None
        assert line.provenance == ()
        assert line.warnings == ()

    def test_credit_line_with_offsets(self):
        line = make_cost_line(
            line_type=LineType.CREDIT,
            component_key="rebate.marketplace_promo",
            offsets=make_offsets(),
            price_dependency=PriceDependency.FIXED,
            original=make_original(
                amount=Decimal("40.00"), unrounded_amount=Decimal("40.00"), currency="INR"
            ),
            converted=make_converted(
                amount=Decimal("40.00"), unrounded_amount=Decimal("40.00")
            ),
            fx=None,
            calculation=None,
            rule_ref=None,
            origin=Origin.USER_INPUT,
            status=Status.OK,
            confidence=Confidence.HIGH,
            provenance=(),
            warnings=(),
        )
        assert line.line_type is LineType.CREDIT
        assert line.offsets is not None
        assert line.offsets.category == "marketplace_fee"
        assert line.offsets.component_key == "marketplace.referral"

    def test_income_line(self):
        line = make_cost_line(
            line_type=LineType.INCOME,
            category="shipping_income",
            component_key="income.shipping_charged",
            owner_engine=Owner.SCENARIO_INPUTS,
            payer=Payer.BUYER,
            offsets=None,
        )
        assert line.line_type is LineType.INCOME
        assert line.offsets is None

    def test_all_four_origin_values_construct(self):
        for origin in Origin:
            make_cost_line(origin=origin)

    def test_missing_line_with_status_reason(self):
        # The shape of golden line 10 (tax.us_sales_tax): out_of_scope
        # lines carry status_reason and null amounts.
        line = make_cost_line(
            component_key="tax.us_sales_tax",
            category="sales_tax",
            owner_engine=Owner.TAX,
            label="US sales tax",
            price_dependency=None,
            rounding=None,
            fx=None,
            calculation=None,
            rule_ref=None,
            origin=Origin.USER_INPUT,
            status=Status.OUT_OF_SCOPE,
            status_reason=StatusReason(
                code=ErrorCode.DECLARED_OUT_OF_SCOPE,
                detail="Declared out of scope by corridor configuration.",
                required_input=None,
            ),
            freshness=Freshness.NOT_APPLICABLE,
            confidence=None,
            warnings=(),
            provenance=(),
        )
        assert line.status is Status.OUT_OF_SCOPE
        assert line.status_reason.code is ErrorCode.DECLARED_OUT_OF_SCOPE

    def test_user_override_line(self):
        line = make_cost_line(
            origin=Origin.USER_OVERRIDE,
            override=make_override(),
        )
        assert line.override is not None
        assert line.override.overridden_parameter is OverriddenParameter.RATE
        assert line.override.computed_amount == Decimal("76.50")


# ---------------------------------------------------------------------------
# Optional collection defaults (C1 correction)
# ---------------------------------------------------------------------------


class TestOptionalCollectionDefaults:
    """The four collections the C0 field table marks Required = No.

    ``depends_on``, ``input_refs``, ``includes`` and ``warnings``
    default to empty tuples when omitted. No other field gains a
    default: J1 order, field types and the required-ness of every
    other field (``provenance`` included) are unchanged.
    """

    @pytest.mark.parametrize("field", OPTIONAL_COLLECTIONS)
    def test_omitted_collection_defaults_to_empty_tuple(self, field):
        line = make_cost_line_omitting(field)
        assert isinstance(getattr(line, field), tuple)
        assert getattr(line, field) == ()

    def test_all_four_omitted_at_once(self):
        line = make_cost_line_omitting(*OPTIONAL_COLLECTIONS)
        for field in OPTIONAL_COLLECTIONS:
            assert getattr(line, field) == ()
        # The rest of the line is unaffected by the omissions.
        assert line.line_id == "ln_0001"
        assert line.provenance == ()

    def test_only_the_four_collections_carry_defaults(self):
        # Guard against scope creep: exactly these four fields have
        # defaults, and each default is the empty tuple.
        defaults = {
            f.name: f.default
            for f in dataclasses.fields(CostLine)
            if f.default is not dataclasses.MISSING
        }
        assert defaults == {field: () for field in OPTIONAL_COLLECTIONS}

    def test_costline_construction_is_keyword_only(self):
        # The four defaults sit inside the fixed J1 order (depends_on
        # is field 5 of 30, ahead of required fields), which Python
        # dataclasses allow only for keyword-only fields (3.10+).
        # Positional construction of the 30-field model was never part
        # of the tested surface.
        with pytest.raises(TypeError):
            CostLine("1.0", "ln_0001", 1, "product.cost")


# ---------------------------------------------------------------------------
# Type rejection
# ---------------------------------------------------------------------------


class TestTypeRejection:
    DECIMAL_BUILDERS = [
        pytest.param(
            lambda bad: make_allocation(input_amount=bad), id="allocation.input_amount"
        ),
        pytest.param(lambda bad: make_original(amount=bad), id="original.amount"),
        pytest.param(
            lambda bad: make_original(unrounded_amount=bad),
            id="original.unrounded_amount",
        ),
        pytest.param(lambda bad: make_converted(amount=bad), id="converted.amount"),
        pytest.param(
            lambda bad: make_converted(unrounded_amount=bad),
            id="converted.unrounded_amount",
        ),
        pytest.param(lambda bad: make_fx(stored_rate=bad), id="fx.stored_rate"),
        pytest.param(lambda bad: make_fx(rate_applied=bad), id="fx.rate_applied"),
        pytest.param(
            lambda bad: make_calculation(base_amount=bad), id="calculation.base_amount"
        ),
        pytest.param(
            lambda bad: make_override(computed_parameter_value=bad),
            id="override.computed_parameter_value",
        ),
        pytest.param(
            lambda bad: make_override(computed_amount=bad),
            id="override.computed_amount",
        ),
    ]

    @pytest.mark.parametrize("builder", DECIMAL_BUILDERS)
    @pytest.mark.parametrize("bad", [1.5, 3, "9.00", True])
    def test_decimal_fields_reject_non_decimal(self, builder, bad):
        with pytest.raises(TypeError):
            builder(bad)

    @pytest.mark.parametrize("builder", DECIMAL_BUILDERS)
    @pytest.mark.parametrize(
        "bad",
        [Decimal("NaN"), Decimal("Infinity"), Decimal("-Infinity"), Decimal("sNaN")],
    )
    def test_decimal_fields_reject_non_finite_values(self, builder, bad):
        with pytest.raises(ValueError):
            builder(bad)

    ENUM_BUILDERS = [
        pytest.param(lambda bad: make_cost_line(line_type=bad), id="line_type"),
        pytest.param(lambda bad: make_cost_line(owner_engine=bad), id="owner_engine"),
        pytest.param(lambda bad: make_cost_line(payer=bad), id="payer"),
        pytest.param(lambda bad: make_cost_line(origin=bad), id="origin"),
        pytest.param(lambda bad: make_cost_line(status=bad), id="status"),
        pytest.param(lambda bad: make_cost_line(freshness=bad), id="freshness"),
        pytest.param(lambda bad: make_allocation(input_basis=bad), id="input_basis"),
        pytest.param(lambda bad: make_rounding(mode=bad), id="rounding.mode"),
        pytest.param(
            lambda bad: make_rounding(mode_source=bad), id="rounding.mode_source"
        ),
        pytest.param(lambda bad: make_fx(rate_type=bad), id="fx.rate_type"),
        pytest.param(
            lambda bad: make_calculation(rule_type=bad), id="calculation.rule_type"
        ),
        pytest.param(
            lambda bad: make_override(overridden_parameter=bad),
            id="override.overridden_parameter",
        ),
        pytest.param(
            lambda bad: make_provenance_item(verification_status=bad),
            id="provenance.verification_status",
        ),
        pytest.param(lambda bad: make_status_reason(code=bad), id="status_reason.code"),
        pytest.param(lambda bad: make_warning(code=bad), id="warnings.code"),
    ]

    @pytest.mark.parametrize("builder", ENUM_BUILDERS)
    @pytest.mark.parametrize("bad", ["expense", "no_such_value", 5])
    def test_enum_fields_reject_non_members(self, builder, bad):
        with pytest.raises(TypeError):
            builder(bad)

    @pytest.mark.parametrize("field", ["price_dependency", "confidence"])
    def test_optional_enum_fields_accept_none(self, field):
        assert getattr(make_cost_line(**{field: None}), field) is None

    INT_BUILDERS = [
        pytest.param(lambda bad: make_cost_line(sequence=bad), id="sequence"),
        pytest.param(lambda bad: make_allocation(units_in_basis=bad), id="units_in_basis"),
        pytest.param(lambda bad: make_rounding(minor_units=bad), id="minor_units"),
        pytest.param(lambda bad: make_rule_ref(version=bad), id="rule_ref.version"),
        pytest.param(
            lambda bad: make_provenance_item(version=bad), id="provenance.version"
        ),
    ]

    @pytest.mark.parametrize("builder", INT_BUILDERS)
    def test_int_fields_reject_bool(self, builder):
        with pytest.raises(TypeError):
            builder(True)

    @pytest.mark.parametrize("builder", INT_BUILDERS)
    def test_int_fields_reject_non_int(self, builder):
        for bad in ("1", 1.0, None):
            with pytest.raises(TypeError):
                builder(bad)

    def test_fx_inverted_rejects_int(self):
        with pytest.raises(TypeError):
            make_fx(inverted=1)
        with pytest.raises(TypeError):
            make_fx(inverted=0)

    STR_BUILDERS = [
        pytest.param(lambda bad: make_cost_line(line_id=bad), id="line_id"),
        pytest.param(lambda bad: make_cost_line(category=bad), id="category"),
        pytest.param(lambda bad: make_cost_line(label=bad), id="label"),
        pytest.param(lambda bad: make_original(currency=bad), id="original.currency"),
        pytest.param(lambda bad: make_converted(currency=bad), id="converted.currency"),
        pytest.param(lambda bad: make_fx(pair=bad), id="fx.pair"),
        pytest.param(lambda bad: make_fx(source_id=bad), id="fx.source_id"),
        pytest.param(lambda bad: make_fx(reference_id=bad), id="fx.reference_id"),
        pytest.param(lambda bad: make_calculation(base_ref=bad), id="calculation.base_ref"),
        pytest.param(
            lambda bad: make_calculation(base_currency=bad), id="calculation.base_currency"
        ),
        pytest.param(lambda bad: make_calculation(trace=bad), id="calculation.trace"),
        pytest.param(lambda bad: make_rule_ref(rule_id=bad), id="rule_ref.rule_id"),
        pytest.param(lambda bad: make_rule_ref(rule_key=bad), id="rule_ref.rule_key"),
        pytest.param(lambda bad: make_offsets(category=bad), id="offsets.category"),
        pytest.param(
            lambda bad: make_offsets(component_key=bad), id="offsets.component_key"
        ),
        pytest.param(lambda bad: make_status_reason(detail=bad), id="status_reason.detail"),
        pytest.param(lambda bad: make_warning(message=bad), id="warnings.message"),
        pytest.param(
            lambda bad: make_provenance_item(item_id=bad), id="provenance.item_id"
        ),
        pytest.param(
            lambda bad: make_provenance_item(source_id=bad), id="provenance.source_id"
        ),
        pytest.param(
            lambda bad: make_provenance_item(source_name=bad), id="provenance.source_name"
        ),
    ]

    @pytest.mark.parametrize("builder", STR_BUILDERS)
    @pytest.mark.parametrize("bad", [7, 1.5, True, None])
    def test_str_fields_reject_non_str(self, builder, bad):
        with pytest.raises(TypeError):
            builder(bad)

    MODEL_BUILDERS = [
        pytest.param(lambda bad: make_cost_line(offsets=bad), "Offsets"),
        pytest.param(lambda bad: make_cost_line(allocation=bad), "Allocation"),
        pytest.param(lambda bad: make_cost_line(original=bad), "OriginalAmount"),
        pytest.param(lambda bad: make_cost_line(converted=bad), "ConvertedAmount"),
        pytest.param(lambda bad: make_cost_line(rounding=bad), "Rounding"),
        pytest.param(lambda bad: make_cost_line(fx=bad), "Fx"),
        pytest.param(lambda bad: make_cost_line(calculation=bad), "Calculation"),
        pytest.param(lambda bad: make_cost_line(rule_ref=bad), "RuleRef"),
        pytest.param(lambda bad: make_cost_line(status_reason=bad), "StatusReason"),
        pytest.param(lambda bad: make_cost_line(override=bad), "Override"),
    ]

    @pytest.mark.parametrize(("builder", "model_name"), MODEL_BUILDERS)
    def test_model_fields_reject_dicts_and_other_models(self, builder, model_name):
        with pytest.raises(TypeError, match=model_name):
            builder({"category": "marketplace_fee"})
        # A LineWarning is a model, but never an accepted one for these
        # fields, so it stands in for "instance of the wrong model".
        with pytest.raises(TypeError, match=model_name):
            builder(make_warning())

    @pytest.mark.parametrize("field", ["depends_on", "input_refs", "includes"])
    def test_tuple_fields_reject_a_plain_string(self, field):
        with pytest.raises(TypeError):
            make_cost_line(**{field: "ln_0001"})

    @pytest.mark.parametrize("field", ["depends_on", "input_refs", "includes"])
    def test_tuple_fields_reject_non_iterables(self, field):
        with pytest.raises(TypeError):
            make_cost_line(**{field: 42})

    def test_tuple_fields_reject_mappings(self):
        with pytest.raises(TypeError):
            make_cost_line(depends_on={"ln_0001": None})

    def test_tuple_fields_reject_non_str_items(self):
        with pytest.raises(TypeError):
            make_cost_line(depends_on=[1, 2])

    def test_warnings_reject_non_line_warning_items(self):
        with pytest.raises(TypeError):
            make_cost_line(warnings=[make_status_reason()])

    def test_provenance_rejects_non_provenance_items(self):
        with pytest.raises(TypeError):
            make_cost_line(provenance=[make_warning()])


# ---------------------------------------------------------------------------
# parameters_used (decision U6)
# ---------------------------------------------------------------------------


class TestParametersUsed:
    def test_is_a_read_only_mapping(self):
        calculation = make_calculation()
        assert isinstance(calculation.parameters_used, Mapping)
        assert dict(calculation.parameters_used) == {"rate": "0.15"}
        with pytest.raises(TypeError):
            calculation.parameters_used["rate"] = "0.20"

    def test_defensive_copy_of_the_caller_dict(self):
        source = {"rate": "0.15"}
        calculation = make_calculation(parameters_used=source)
        source["rate"] = "0.99"
        source["extra"] = "x"
        assert dict(calculation.parameters_used) == {"rate": "0.15"}

    def test_rejects_non_str_values(self):
        with pytest.raises(TypeError):
            make_calculation(parameters_used={"rate": 0.15})

    def test_rejects_non_str_keys(self):
        with pytest.raises(TypeError):
            make_calculation(parameters_used={1: "0.15"})

    def test_rejects_non_mapping(self):
        with pytest.raises(TypeError):
            make_calculation(parameters_used=[("rate", "0.15")])

    def test_accepts_empty(self):
        assert dict(make_calculation(parameters_used={}).parameters_used) == {}


# ---------------------------------------------------------------------------
# Required and nullable fields
# ---------------------------------------------------------------------------


class TestNullability:
    OPTIONAL_TOP_LEVEL = [
        "price_dependency",
        "offsets",
        "rounding",
        "fx",
        "calculation",
        "rule_ref",
        "status_reason",
        "confidence",
        "override",
        "notes",
    ]

    @pytest.mark.parametrize("field", OPTIONAL_TOP_LEVEL)
    def test_optional_costline_fields_accept_none(self, field):
        assert getattr(make_cost_line(**{field: None}), field) is None

    @pytest.mark.parametrize(
        "builder",
        [
            pytest.param(lambda: make_allocation(input_amount=None), id="allocation.input_amount"),
            pytest.param(lambda: make_original(amount=None), id="original.amount"),
            pytest.param(
                lambda: make_original(unrounded_amount=None), id="original.unrounded_amount"
            ),
            pytest.param(lambda: make_converted(amount=None), id="converted.amount"),
            pytest.param(
                lambda: make_converted(unrounded_amount=None), id="converted.unrounded_amount"
            ),
            pytest.param(
                lambda: make_status_reason(required_input=None), id="status_reason.required_input"
            ),
            pytest.param(lambda: make_override(reason=None), id="override.reason"),
            pytest.param(
                lambda: make_provenance_item(effective_to=None), id="provenance.effective_to"
            ),
            pytest.param(
                lambda: make_provenance_item(retrieved_at=None), id="provenance.retrieved_at"
            ),
            pytest.param(
                lambda: make_provenance_item(verified_at=None), id="provenance.verified_at"
            ),
        ],
    )
    def test_optional_nested_fields_accept_none(self, builder):
        builder()

    REQUIRED_TOP_LEVEL = [
        "schema_version",
        "line_id",
        "sequence",
        "component_key",
        "line_type",
        "category",
        "label",
        "owner_engine",
        "payer",
        "allocation",
        "original",
        "converted",
        "origin",
        "status",
        "freshness",
        "provenance",
    ]

    @pytest.mark.parametrize("field", REQUIRED_TOP_LEVEL)
    def test_required_costline_fields_reject_none(self, field):
        with pytest.raises(TypeError):
            make_cost_line(**{field: None})

    # Optional per the C0 field table (they default to ()), yet still
    # non-nullable: None is not an acceptable value for any of them.
    @pytest.mark.parametrize("field", OPTIONAL_COLLECTIONS)
    def test_optional_collections_reject_none(self, field):
        with pytest.raises(TypeError):
            make_cost_line(**{field: None})

    @pytest.mark.parametrize(
        "builder",
        [
            pytest.param(lambda: make_fx(stored_rate=None), id="fx.stored_rate"),
            pytest.param(lambda: make_fx(rate_applied=None), id="fx.rate_applied"),
            pytest.param(lambda: make_fx(observed_at=None), id="fx.observed_at"),
            pytest.param(lambda: make_fx(retrieved_at=None), id="fx.retrieved_at"),
            pytest.param(lambda: make_calculation(base_amount=None), id="calculation.base_amount"),
            pytest.param(
                lambda: make_calculation(parameters_used=None), id="calculation.parameters_used"
            ),
            pytest.param(lambda: make_override(computed_amount=None), id="override.computed_amount"),
            pytest.param(
                lambda: make_override(computed_parameter_value=None),
                id="override.computed_parameter_value",
            ),
            pytest.param(
                lambda: make_override(computed_rule_ref=None), id="override.computed_rule_ref"
            ),
            pytest.param(lambda: make_override(entered_at=None), id="override.entered_at"),
            pytest.param(
                lambda: make_provenance_item(effective_from=None), id="provenance.effective_from"
            ),
            pytest.param(
                lambda: make_status_reason(code=None), id="status_reason.code"
            ),
            pytest.param(lambda: make_warning(code=None), id="warnings.code"),
        ],
    )
    def test_required_nested_fields_reject_none(self, builder):
        with pytest.raises(TypeError):
            builder()


# ---------------------------------------------------------------------------
# J1 field constraints
# ---------------------------------------------------------------------------


class TestFieldConstraints:
    def test_schema_version_must_be_exactly_1_0(self):
        with pytest.raises(ValueError, match="schema_version"):
            make_cost_line(schema_version="2.0")
        with pytest.raises(ValueError, match="schema_version"):
            make_cost_line(schema_version="1")

    def test_sequence_must_be_at_least_one(self):
        with pytest.raises(ValueError, match="sequence"):
            make_cost_line(sequence=0)
        make_cost_line(sequence=1)

    def test_units_in_basis_must_be_at_least_one(self):
        with pytest.raises(ValueError, match="units_in_basis"):
            make_allocation(units_in_basis=0)
        make_allocation(units_in_basis=1)

    def test_minor_units_must_be_non_negative(self):
        with pytest.raises(ValueError, match="minor_units"):
            make_rounding(minor_units=-1)
        make_rounding(minor_units=0)

    def test_label_length_limit(self):
        make_cost_line(label="x" * 120)
        with pytest.raises(ValueError, match="label"):
            make_cost_line(label="x" * 121)

    def test_notes_length_limit(self):
        make_cost_line(notes="x" * 500)
        with pytest.raises(ValueError, match="notes"):
            make_cost_line(notes="x" * 501)

    @pytest.mark.parametrize(
        "key",
        [
            "duty.bcd",
            "marketplace.referral",
            "a",
            "a123",
            "tax.us_sales_tax",
            "fx.sale_conversion",
        ],
    )
    def test_component_key_valid(self, key):
        assert make_cost_line(component_key=key).component_key == key

    @pytest.mark.parametrize(
        "key", ["1abc", "Abc", "-abc", "duty.bcd ", "", "duty-bcd", ".abc"]
    )
    def test_component_key_invalid(self, key):
        with pytest.raises(ValueError, match="component_key"):
            make_cost_line(component_key=key)

    def test_non_empty_strings_u2_u3_u10(self):
        with pytest.raises(ValueError, match="fx.pair"):
            make_fx(pair="")
        with pytest.raises(ValueError, match="trust_tier"):
            make_provenance_item(trust_tier="")
        with pytest.raises(ValueError, match="item_type"):
            make_provenance_item(item_type="")


# ---------------------------------------------------------------------------
# Timestamps and dates
# ---------------------------------------------------------------------------


class TestTimestampsAndDates:
    NAIVE = datetime(2026, 1, 15, 12, 0)
    KOLKATA = datetime(
        2026, 1, 15, 12, 0, tzinfo=timezone(timedelta(hours=5, minutes=30))
    )

    TIMESTAMP_BUILDERS = [
        pytest.param(lambda bad: make_fx(observed_at=bad), id="fx.observed_at"),
        pytest.param(lambda bad: make_fx(retrieved_at=bad), id="fx.retrieved_at"),
        pytest.param(lambda bad: make_override(entered_at=bad), id="override.entered_at"),
        pytest.param(
            lambda bad: make_provenance_item(retrieved_at=bad), id="provenance.retrieved_at"
        ),
        pytest.param(
            lambda bad: make_provenance_item(verified_at=bad), id="provenance.verified_at"
        ),
    ]

    @pytest.mark.parametrize("builder", TIMESTAMP_BUILDERS)
    def test_timestamps_must_be_timezone_aware(self, builder):
        with pytest.raises(ValueError):
            builder(self.NAIVE)

    @pytest.mark.parametrize("builder", TIMESTAMP_BUILDERS)
    def test_timestamps_must_be_utc(self, builder):
        with pytest.raises(ValueError):
            builder(self.KOLKATA)

    @pytest.mark.parametrize("builder", TIMESTAMP_BUILDERS)
    def test_timestamps_reject_dates(self, builder):
        with pytest.raises(TypeError):
            builder(date(2026, 1, 15))

    def test_provenance_dates_reject_datetimes(self):
        with pytest.raises(TypeError):
            make_provenance_item(effective_from=utc_datetime())
        with pytest.raises(TypeError):
            make_provenance_item(effective_to=utc_datetime())

    def test_utc_datetimes_accepted(self):
        fx = make_fx(observed_at=utc_datetime(), retrieved_at=utc_datetime())
        assert fx.observed_at.tzinfo is UTC
        item = make_provenance_item(
            retrieved_at=utc_datetime(), verified_at=utc_datetime()
        )
        assert item.verified_at.tzinfo is UTC


# ---------------------------------------------------------------------------
# Deep immutability (model-level precondition for CL-19)
# ---------------------------------------------------------------------------


class TestDeepImmutability:
    """Model-level precondition for CL-19.

    CL-19 (a persisted run is immutable; a correction creates a new run
    with ``parent_run_id``) is an M2 persistence obligation. These tests
    prove only that the model layer cannot be mutated in place - a
    necessary precondition - and claim nothing about persisted state.
    """

    @pytest.mark.parametrize(
        "field",
        [
            "line_id",
            "sequence",
            "category",
            "label",
            "origin",
            "status",
            "confidence",
            "notes",
        ],
    )
    def test_field_reassignment_raises(self, field):
        line = make_cost_line()
        with pytest.raises(dataclasses.FrozenInstanceError):
            setattr(line, field, None)

    def test_new_attributes_raise(self):
        # Slots classes carry no __dict__. Depending on the Python
        # version, assigning an unknown attribute on a frozen slots
        # dataclass surfaces as AttributeError (no such slot) or as the
        # frozen-dataclass TypeError; both prove nothing was set.
        for instance in _sample_instances():
            with pytest.raises((AttributeError, TypeError)):
                instance.brand_new_attribute = 1
            assert not hasattr(instance, "__dict__")
            assert not hasattr(instance, "brand_new_attribute")

    def test_nested_models_are_frozen(self):
        line = make_cost_line()
        with pytest.raises(dataclasses.FrozenInstanceError):
            line.allocation.units_in_basis = 2
        with pytest.raises(dataclasses.FrozenInstanceError):
            line.fx.pair = "EUR/USD"
        with pytest.raises(dataclasses.FrozenInstanceError):
            line.provenance[0].trust_tier = "verified"

    def test_tuple_fields_are_defensively_copied(self):
        depends = ["ln_0001"]
        input_refs = ["product_cost"]
        includes = ["product.cost"]
        warnings = [make_warning()]
        provenance = [make_provenance_item()]
        line = make_cost_line(
            depends_on=depends,
            input_refs=input_refs,
            includes=includes,
            warnings=warnings,
            provenance=provenance,
        )
        depends.append("ln_0002")
        input_refs.append("packaging")
        includes.append("other.cost")
        warnings.append(make_warning())
        provenance.append(make_provenance_item())
        assert isinstance(line.depends_on, tuple)
        assert isinstance(line.input_refs, tuple)
        assert isinstance(line.includes, tuple)
        assert isinstance(line.warnings, tuple)
        assert isinstance(line.provenance, tuple)
        assert line.depends_on == ("ln_0001",)
        assert line.input_refs == ("product_cost",)
        assert line.includes == ("product.cost",)
        assert len(line.warnings) == 1
        assert len(line.provenance) == 1


# ---------------------------------------------------------------------------
# Decimal preservation (approved amendment: unrounded values carry no
# input-scale limit and are never quantized)
# ---------------------------------------------------------------------------


class TestDecimalPreservation:
    def test_unrounded_amounts_are_never_quantized(self):
        exact = Decimal("76.500000000000000000000123456789")
        converted = make_converted(unrounded_amount=exact)
        assert converted.unrounded_amount == exact
        assert str(converted.unrounded_amount) == "76.500000000000000000000123456789"

    def test_base_amount_is_never_quantized(self):
        exact = Decimal("1234567890.123456789012345678901234567890")
        assert make_calculation(base_amount=exact).base_amount == exact

    def test_high_scale_fx_rates_are_preserved(self):
        rate = Decimal("0.0117647058823529")
        fx = make_fx(stored_rate=rate, rate_applied=rate, inverted=True)
        assert fx.stored_rate == rate
        assert fx.rate_applied == rate

    def test_input_scale_limits_are_not_applied_at_construction(self):
        # CL-02/CA-6 range rules are check-time. The model layer keeps
        # them constructible so every invariant keeps a failing example.
        make_original(amount=Decimal("1000000000000.01"))  # over the money cap
        make_original(amount=Decimal("-0.01"))  # negative
        make_original(unrounded_amount=Decimal("1.123456789"))  # beyond 6 dp


# ---------------------------------------------------------------------------
# Compatibility with money and errors
# ---------------------------------------------------------------------------


class TestMoneyAndErrorsCompatibility:
    def test_rounding_holds_money_vocabularies(self):
        rounding = make_rounding()
        assert isinstance(rounding.mode, RoundingMode)
        assert isinstance(rounding.mode_source, ModeSource)

    def test_rounding_accepts_every_money_mode_member(self):
        for mode in RoundingMode:
            for source in ModeSource:
                Rounding(mode=mode, minor_units=2, mode_source=source)

    def test_reason_and_warning_codes_are_registry_members(self):
        assert isinstance(make_status_reason().code, ErrorCode)
        assert isinstance(make_warning().code, ErrorCode)

    def test_registry_codes_used_in_test_data_exist(self):
        # The codes used above are real M1-2 registry members (J2).
        for name in (
            "MISSING_INPUT",
            "RULE_UNVERIFIED",
            "FX_STALE",
            "HS_CODE_USER_DECLARED",
            "INCLUDED_IN_INPUT",
            "DECLARED_OUT_OF_SCOPE",
            "FIXTURE_DATA",
        ):
            assert ErrorCode[name] is not None


# ---------------------------------------------------------------------------
# Positional construction pins the J1 field order behaviourally
# ---------------------------------------------------------------------------


class TestPositionalConstruction:
    def test_allocation_positional(self):
        allocation = Allocation(InputBasis.PER_UNIT, 1, Decimal("9.00"))
        assert allocation.input_basis is InputBasis.PER_UNIT
        assert allocation.units_in_basis == 1
        assert allocation.input_amount == Decimal("9.00")

    def test_rounding_positional(self):
        rounding = Rounding(ROUNDING_MODE, 2, MODE_SOURCE)
        assert rounding.mode is ROUNDING_MODE
        assert rounding.minor_units == 2
        assert rounding.mode_source is MODE_SOURCE

    def test_rule_ref_positional(self):
        ref = RuleRef("rule_000042", "fix.mkt.fixturemart.referral.apparel", 1)
        assert ref.rule_key == "fix.mkt.fixturemart.referral.apparel"
        assert ref.version == 1

    def test_fx_positional(self):
        fx = Fx(
            "USD/INR",
            Decimal("85.0000000000"),
            Decimal("85.0000000000"),
            False,
            FxRateType.REFERENCE_MID,
            utc_datetime(),
            utc_datetime(),
            "fixture-fx-01",
            "fxr_fix_0001",
        )
        assert fx.pair == "USD/INR"
        assert fx.inverted is False

    def test_provenance_item_positional(self):
        item = ProvenanceItem(
            "rule",
            "fix.mkt.fixturemart.referral.apparel",
            1,
            "fixture-mkt-01",
            "Fixture marketplace fee schedule",
            "fixture",
            date(2025, 1, 1),
            None,
            utc_datetime(),
            None,
            VerificationStatus.FIXTURE,
        )
        assert item.trust_tier == "fixture"
        assert item.verification_status is VerificationStatus.FIXTURE


# ---------------------------------------------------------------------------
# Equality
# ---------------------------------------------------------------------------


class TestEquality:
    def test_equal_lines_compare_equal(self):
        assert make_cost_line() == make_cost_line()

    def test_lines_differing_in_one_field_are_unequal(self):
        assert make_cost_line() != make_cost_line(sequence=6)


# ---------------------------------------------------------------------------
# The construction boundary: what C1 does not enforce (later tasks own it)
# ---------------------------------------------------------------------------


class TestConstructionBoundary:
    """Documents that CL-02..CL-18 are check-time, not construction-time.

    Each test constructs a line that violates one invariant on purpose;
    the failing examples for the invariants module are therefore
    constructible, as the M1-3 gate requires.
    """

    def test_cl09_presence_rules_not_enforced(self):
        # A user_override line without an override object constructs; the
        # iff-rule is CL-09.
        line = make_cost_line(origin=Origin.USER_OVERRIDE, override=None)
        assert line.override is None

    def test_cl11_owner_category_compatibility_not_enforced(self):
        line = make_cost_line(category="freight", owner_engine=Owner.TAX)
        assert line.owner_engine is Owner.TAX

    def test_cl11_unknown_category_not_enforced(self):
        make_cost_line(category="not_a_vocabulary_category")

    def test_cl13_credit_shape_not_enforced(self):
        make_cost_line(line_type=LineType.CREDIT, offsets=None)

    def test_cl14_income_payer_not_enforced(self):
        make_cost_line(
            line_type=LineType.INCOME,
            category="shipping_income",
            payer=Payer.SELLER,
            offsets=None,
        )

    def test_cl05_fx_presence_not_enforced(self):
        # Same-currency line with an fx object constructs.
        make_cost_line(
            original=make_original(currency="INR"),
            converted=make_converted(currency="INR"),
            fx=make_fx(),
        )
