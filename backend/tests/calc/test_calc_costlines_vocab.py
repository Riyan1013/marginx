"""Vocabulary tests for the costlines package (M1-3, C1).

Every enum is pinned to its exact approved value set (MP J1/J2, B6/B12
and the approved C0 source-reconciliation report section 4, decisions
U1..U10), and the J3 category-owner table is pinned row by row. J3 lists
15 categories across five owners; the "13 categories" wording in the C0
report's header is a stale count carried over from the pre-J3 A3
vocabulary (which lacked the two income categories) - the table itself
governs and is what the tests below assert.
"""

import enum

import pytest

from finance.calc.costlines.vocab import (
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

EXACT_VALUE_SETS = [
    pytest.param(LineType, {"expense", "credit", "income"}, id="line_type"),
    pytest.param(
        Owner,
        {"scenario_inputs", "currency", "cross_border", "tax", "marketplace"},
        id="owner_engine",
    ),
    pytest.param(Payer, {"seller", "buyer", "third_party"}, id="payer"),
    pytest.param(
        PriceDependency, {"fixed", "proportional", "nonlinear"}, id="price_dependency"
    ),
    pytest.param(
        InputBasis, {"per_unit", "per_order", "per_shipment"}, id="allocation.input_basis"
    ),
    pytest.param(
        Origin,
        {"user_input", "user_override", "rule_computed", "reference_lookup"},
        id="origin",
    ),
    pytest.param(Status, {"ok", "estimated", "missing", "out_of_scope"}, id="status"),
    pytest.param(
        Freshness,
        {"fresh", "stale", "unverified", "not_applicable"},
        id="freshness",
    ),
    pytest.param(Confidence, {"high", "medium", "low"}, id="confidence"),
    pytest.param(
        FxRateType,
        {"reference_mid", "bid", "ask", "user_override", "customs_official"},
        id="fx.rate_type",
    ),
    pytest.param(
        OverriddenParameter, {"amount", "rate", "band"}, id="override.overridden_parameter"
    ),
    pytest.param(
        RuleType,
        {
            "percentage_of_base",
            "flat_amount",
            "tiered_slab",
            "threshold_exemption",
            "composite_sequence",
            "valuation_basis",
            "conversion_cost",
            "per_unit_amount",
            "tiered_marginal",
            "rate_card",
            "reference_mapping",
        },
        id="calculation.rule_type",
    ),
    pytest.param(
        VerificationStatus,
        {"proposed", "verified", "rejected", "superseded", "fixture"},
        id="provenance.verification_status",
    ),
]

# The seven MVP rule types (decision U1); the other four are Later.
MVP_RULE_TYPES = {
    "percentage_of_base",
    "flat_amount",
    "tiered_slab",
    "threshold_exemption",
    "composite_sequence",
    "valuation_basis",
    "conversion_cost",
}


class TestConstants:
    def test_schema_version_is_1_0(self):
        assert SCHEMA_VERSION == "1.0"

    def test_confidence_policy_version_is_1_0(self):
        # Decision U9.
        assert CONFIDENCE_POLICY_VERSION == "1.0"


class TestEnumValueSets:
    @pytest.mark.parametrize(("enum_type", "values"), EXACT_VALUE_SETS)
    def test_exact_values(self, enum_type, values):
        assert {member.value for member in enum_type} == values

    @pytest.mark.parametrize(("enum_type", "values"), EXACT_VALUE_SETS)
    def test_every_value_resolves_to_a_member(self, enum_type, values):
        for value in values:
            assert enum_type(value).value == value

    def test_rule_type_has_eleven_members_including_the_seven_mvp_values(self):
        # Decision U1: the enum carries all 11 catalogue values; M1
        # implements only the seven MVP types.
        assert len(RuleType) == 11
        assert {m.value for m in RuleType if m.value in MVP_RULE_TYPES} == MVP_RULE_TYPES

    @pytest.mark.parametrize(("enum_type", "values"), EXACT_VALUE_SETS)
    def test_members_are_str_enums(self, enum_type, values):
        # Same flavour as the M1-2 ErrorCode registry: the wire value
        # equals the member value (CA-5), and members are real enum
        # members, not plain strings.
        for member in enum_type:
            assert isinstance(member, enum.StrEnum)
            assert member.value == member


EXPECTED_CATEGORY_OWNER = {
    "product_cost": "scenario_inputs",
    "packaging": "scenario_inputs",
    "other": "scenario_inputs",
    "shipping_income": "scenario_inputs",
    "other_income": "scenario_inputs",
    "freight": "cross_border",
    "insurance": "cross_border",
    "brokerage": "cross_border",
    "customs_duty": "cross_border",
    "import_tax": "tax",
    "sales_tax": "tax",
    "marketplace_fee": "marketplace",
    "payment_fee": "marketplace",
    "fulfilment": "marketplace",
    "fx_cost": "currency",
}

EXPECTED_CATEGORY_LINE_TYPE = {
    "product_cost": "expense",
    "packaging": "expense",
    "other": "expense",
    "shipping_income": "income",
    "other_income": "income",
    "freight": "expense",
    "insurance": "expense",
    "brokerage": "expense",
    "customs_duty": "expense",
    "import_tax": "expense",
    "sales_tax": "expense",
    "marketplace_fee": "expense",
    "payment_fee": "expense",
    "fulfilment": "expense",
    "fx_cost": "expense",
}


class TestJ3CategoryTables:
    def test_category_owner_is_exact(self):
        # J3 traced row by row (C0 report section 5): 15 categories,
        # five owners.
        assert {
            key: owner.value for key, owner in CATEGORY_OWNER.items()
        } == EXPECTED_CATEGORY_OWNER

    def test_category_line_type_is_exact(self):
        assert {
            key: line_type.value for key, line_type in CATEGORY_LINE_TYPE.items()
        } == EXPECTED_CATEGORY_LINE_TYPE

    def test_every_category_has_exactly_one_owner(self):
        assert len(CATEGORY_OWNER) == 15
        assert set(CATEGORY_OWNER) == set(CATEGORY_LINE_TYPE)
        assert len(set(CATEGORY_OWNER.values())) == 5

    def test_owner_and_line_type_values_are_members(self):
        assert all(isinstance(owner, Owner) for owner in CATEGORY_OWNER.values())
        assert all(isinstance(lt, LineType) for lt in CATEGORY_LINE_TYPE.values())

    def test_only_the_two_income_categories_map_to_income(self):
        income_categories = [
            key
            for key, line_type in CATEGORY_LINE_TYPE.items()
            if line_type is LineType.INCOME
        ]
        assert income_categories == ["shipping_income", "other_income"]

    def test_tables_are_read_only(self):
        with pytest.raises(TypeError):
            CATEGORY_OWNER["loyalty"] = Owner.MARKETPLACE
        with pytest.raises(TypeError):
            CATEGORY_LINE_TYPE["loyalty"] = LineType.INCOME
