"""Tests for the M1-2 Task 2 ``ErrorItem`` model (test-first).

``ErrorItem`` (import path ``finance.calc.errors.models.ErrorItem``) is
the single item shape of the CA-4 error envelope::

    {"type": <code>, "loc": [<path...>], "msg": <message>}

This file is written BEFORE ``models.py`` exists (Task 2A). Until
Task 2B lands, collection fails with an ImportError for
``finance.calc.errors.models`` -- that is the expected initial state.

Contract under test (approved M1-2 Task 2 design):

 1. Fields: ``type``, ``loc`` and ``msg`` only.
 2. ``type`` is a registered HTTP-error code: one of the 14
    ``REQUEST_ERROR`` or 3 ``INTERNAL_ERROR`` codes of the existing
    registry (J2 + CA-4 + CA-13). The registry is the source of truth;
    all other 20 registered codes are rejected, as are unknown values.
 3. ``loc`` is a tuple whose elements are strings or integers.
    Booleans are explicitly rejected even though ``bool`` subclasses
    ``int``; floats, ``None``, lists and other values are rejected.
 4. ``msg`` is a non-empty string.
 5. ``INTERNAL_ERROR``-family items: ``loc`` must be empty and ``msg``
    non-empty.
 6. Items are immutable.
 7. ``to_dict()`` returns a plain ``dict`` with exactly ``type``,
    ``loc`` (converted to a list) and ``msg``.
 8. The returned dict is JSON serializable.
 9. Boundary and invalid-input behaviour is pinned below.

Pinned assumptions (see the Task 2A report; flip the corresponding
test if the project decides otherwise):

 A1 Every invalid construction raises ``ValueError`` (a subclass is
    acceptable). ``EXPECTED_INVALID`` is the single switch point.
 A2 The constructor accepts positional arguments in CA-4 order
    ``(type, loc, msg)`` as well as keywords.
 A3 ``type`` accepts an ``ErrorCode`` member or its canonical wire
    string, case-sensitively (mirroring ``registry.get_spec``); the
    stored form is not pinned (tests compare with ``==``).
 A4 "Non-empty msg" means non-blank: whitespace-only is rejected.
 A5 ``to_dict()`` returns plain JSON values (``str``, ``list``) and
    leaks no mutable state.
 A6 Literal reading of "strings or integers": empty-string, negative
    and large integer elements are accepted. The ``loc`` value itself
    must be a tuple: a bare string or a list is rejected.
 A7 If ``ErrorItem`` is a dataclass its field names are exactly
    ``("type", "loc", "msg")``; non-dataclass implementations are
    accepted as long as the behaviour above holds.

Run from ``backend/``:

    python -m pytest tests/calc/test_calc_errors_models.py
"""

from __future__ import annotations

import dataclasses
import json

import pytest

from finance.calc.errors import (
    ErrorCode,
    ErrorFamily,
    all_codes,
    codes_in_family,
    get_spec,
    is_registered,
)
from finance.calc.errors.models import ErrorItem

#: Single switch point for the invalid-construction exception type
#: (assumption A1). ``pytest.raises`` accepts subclasses, so a
#: dedicated ``ErrorItemValidationError(ValueError)`` also passes.
EXPECTED_INVALID = ValueError

#: The registry is the source of truth for which codes are allowed.
REQUEST_CODES = codes_in_family(ErrorFamily.REQUEST_ERROR)
INTERNAL_CODES = codes_in_family(ErrorFamily.INTERNAL_ERROR)
HTTP_ERROR_CODES = REQUEST_CODES + INTERNAL_CODES
OTHER_CODES = tuple(
    code for code in all_codes() if code not in HTTP_ERROR_CODES
)
OTHER_CODE_STRINGS = tuple(code.value for code in OTHER_CODES)

#: Counts as of the approved M1-2 Task 1 registry (37 codes total).
EXPECTED_REQUEST_COUNT = 14
EXPECTED_INTERNAL_COUNT = 3
EXPECTED_OTHER_COUNT = 20

#: Non-empty locs used to prove internal-family items reject them.
NON_EMPTY_LOCS = (("body",), ("correlationId",), ("overrides", 0))

VALID_MSG = "A perfectly valid message."


class TestRegistrySourceOfTruth:
    """The allowed/rejected code sets are derived from the registry."""

    def test_family_counts(self):
        assert len(REQUEST_CODES) == EXPECTED_REQUEST_COUNT
        assert len(INTERNAL_CODES) == EXPECTED_INTERNAL_COUNT
        assert len(OTHER_CODES) == EXPECTED_OTHER_COUNT
        assert (
            len(REQUEST_CODES)
            + len(INTERNAL_CODES)
            + len(OTHER_CODES)
            == len(all_codes())
            == 37
        )

    def test_internal_codes_are_the_ca4_trio(self):
        assert {code.name for code in INTERNAL_CODES} == {
            "INTERNAL_ERROR",
            "CALCULATION_ERROR",
            "INVARIANT_VIOLATION",
        }

    def test_other_codes_span_the_non_http_families(self):
        assert {get_spec(code).family for code in OTHER_CODES} == {
            ErrorFamily.STATUS_REASON,
            ErrorFamily.WARNING,
            ErrorFamily.RUN_PARITY,
        }


class TestConstructionAccepted:
    """Requirement 2: only the 17 HTTP-error codes construct an item."""

    def test_positional_construction_in_ca4_order(self):
        # Assumption A2: positional order is (type, loc, msg).
        item = ErrorItem(
            ErrorCode.FIXTURE_DATA_NOT_ALLOWED,
            ("corridorId",),
            "Fixture corridors are not enabled.",
        )
        assert item.type == ErrorCode.FIXTURE_DATA_NOT_ALLOWED
        assert item.loc == ("corridorId",)
        assert item.msg == "Fixture corridors are not enabled."

    def test_keyword_construction(self):
        item = ErrorItem(
            type=ErrorCode.UNKNOWN_FLAG,
            loc=("flags", "giftWrap"),
            msg=VALID_MSG,
        )
        assert item.type == ErrorCode.UNKNOWN_FLAG
        assert item.loc == ("flags", "giftWrap")
        assert item.msg == VALID_MSG

    @pytest.mark.parametrize(
        "code", REQUEST_CODES, ids=lambda code: code.name
    )
    def test_every_request_code_is_accepted(self, code):
        item = ErrorItem(code, ("body",), VALID_MSG)
        assert get_spec(item.type).family is ErrorFamily.REQUEST_ERROR
        assert is_registered(item.type)

    @pytest.mark.parametrize(
        "code", INTERNAL_CODES, ids=lambda code: code.name
    )
    def test_every_internal_code_is_accepted_with_empty_loc(self, code):
        item = ErrorItem(code, (), "corr-7f3a")
        assert get_spec(item.type).family is ErrorFamily.INTERNAL_ERROR
        assert is_registered(item.type)
        assert item.loc == ()

    def test_type_accepts_canonical_wire_string(self):
        # Assumption A3: member or canonical string, case-sensitive.
        item = ErrorItem("CORRIDOR_NOT_AVAILABLE", ("corridorId",), VALID_MSG)
        assert item.type == ErrorCode.CORRIDOR_NOT_AVAILABLE
        assert get_spec(item.type).family is ErrorFamily.REQUEST_ERROR

    def test_type_accepts_wire_string_for_internal_code(self):
        item = ErrorItem("CALCULATION_ERROR", (), "corr-1")
        assert item.type == ErrorCode.CALCULATION_ERROR

    def test_empty_loc_is_allowed_for_request_codes(self):
        # Boundary: only internal-family items require an empty loc.
        item = ErrorItem(ErrorCode.UNKNOWN_FLAG, (), VALID_MSG)
        assert item.loc == ()

    def test_loc_accepts_mixed_string_and_integer_segments(self):
        item = ErrorItem(
            ErrorCode.OVERRIDE_MUST_TARGET_RATE,
            ("body", "overrides", 0),
            VALID_MSG,
        )
        assert isinstance(item.loc, tuple)
        assert item.loc == ("body", "overrides", 0)

    @pytest.mark.parametrize(
        "element", [0, -1, 2**31], ids=["zero", "negative", "large"]
    )
    def test_integer_element_boundaries_are_accepted(self, element):
        # Assumption A6: "integers" carries no sign or size constraint.
        item = ErrorItem(ErrorCode.UNKNOWN_FLAG, ("flags", element), VALID_MSG)
        assert item.loc == ("flags", element)

    def test_empty_string_element_is_accepted(self):
        # Assumption A6: literal reading; a string element need not be
        # non-empty.
        item = ErrorItem(ErrorCode.UNKNOWN_FLAG, ("",), VALID_MSG)
        assert item.loc == ("",)

    def test_unicode_strings_are_accepted(self):
        item = ErrorItem(
            ErrorCode.UNSUPPORTED_CALCULATION_CURRENCY,
            ("café",),
            "Currency ₹ is not supported.",
        )
        assert item.loc == ("café",)
        assert item.msg == "Currency ₹ is not supported."


class TestTypeRejection:
    """Requirement 2: everything else is rejected."""

    @pytest.mark.parametrize(
        "code", OTHER_CODES, ids=lambda code: code.name
    )
    def test_non_http_registered_codes_are_rejected(self, code):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(code, ("body",), VALID_MSG)

    @pytest.mark.parametrize("code", OTHER_CODE_STRINGS)
    def test_non_http_registered_code_strings_are_rejected(self, code):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(code, ("body",), VALID_MSG)

    @pytest.mark.parametrize(
        "value",
        ["NOT_A_CODE", "", "unknown_flag", "UNKNOWN_FLAG "],
        ids=["unknown", "empty", "lowercase", "trailing-space"],
    )
    def test_unknown_strings_are_rejected(self, value):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(value, ("body",), VALID_MSG)

    @pytest.mark.parametrize(
        "value", ["invalid_decimal", "Invalid_Decimal"]
    )
    def test_lookups_are_case_sensitive(self, value):
        # CA-5: codes are identifiers and are never transformed.
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(value, ("body", "sellingPrice"), VALID_MSG)

    @pytest.mark.parametrize(
        "value",
        [
            None,
            123,
            3.14,
            True,
            False,
            [],
            ["UNKNOWN_FLAG"],
            {},
            b"UNKNOWN_FLAG",
            ErrorCode,
            ErrorFamily,
            ErrorFamily.WARNING,
            "warning",
        ],
        ids=[
            "none",
            "int",
            "float",
            "true",
            "false",
            "empty-list",
            "list",
            "dict",
            "bytes",
            "errorcode-class",
            "errorfamily-class",
            "family-member",
            "family-string",
        ],
    )
    def test_non_code_values_are_rejected(self, value):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(value, ("body",), VALID_MSG)


class TestLocRejection:
    """Requirement 3: ``loc`` itself must be a tuple (assumption A6)."""

    @pytest.mark.parametrize(
        "loc",
        [
            None,
            ["corridorId"],
            "corridorId",
            0,
            3.14,
            True,
            {"a": 1},
            {"a"},
        ],
        ids=[
            "none",
            "list",
            "bare-string",
            "int",
            "float",
            "bool",
            "dict",
            "set",
        ],
    )
    def test_non_tuple_loc_is_rejected(self, loc):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(ErrorCode.UNKNOWN_FLAG, loc, VALID_MSG)


class TestLocElementRejection:
    """Requirement 3: elements must be strings or integers only."""

    @pytest.mark.parametrize(
        "loc",
        [("body", True), ("body", False), (True,), (False,)],
        ids=["true", "false", "only-true", "only-false"],
    )
    def test_boolean_elements_are_rejected(self, loc):
        # ``bool`` subclasses ``int``; the contract rejects it anyway.
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(ErrorCode.UNKNOWN_FLAG, loc, VALID_MSG)

    @pytest.mark.parametrize(
        "loc",
        [
            ("body", 1.0),
            (1.5,),
            ("body", float("nan")),
            ("body", float("inf")),
            ("body", float("-inf")),
        ],
        ids=["float", "only-float", "nan", "inf", "neg-inf"],
    )
    def test_float_elements_are_rejected(self, loc):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(ErrorCode.UNKNOWN_FLAG, loc, VALID_MSG)

    @pytest.mark.parametrize(
        "loc", [("body", None), (None,)], ids=["nested", "only-none"]
    )
    def test_none_elements_are_rejected(self, loc):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(ErrorCode.UNKNOWN_FLAG, loc, VALID_MSG)

    @pytest.mark.parametrize(
        "loc",
        [
            ("body", ["x"]),
            ("body", ("x",)),
            ("body", {"k": 1}),
            ("body", {"x"}),
            ("body", b"x"),
            ("body", bytearray(b"x")),
            ("body", object()),
        ],
        ids=[
            "list",
            "nested-tuple",
            "dict",
            "set",
            "bytes",
            "bytearray",
            "object",
        ],
    )
    def test_container_and_other_elements_are_rejected(self, loc):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(ErrorCode.UNKNOWN_FLAG, loc, VALID_MSG)

    def test_first_invalid_element_is_rejected(self):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(ErrorCode.UNKNOWN_FLAG, ("body", "ok", 1.0), VALID_MSG)


class TestMsgValidation:
    """Requirement 4: ``msg`` must be a non-empty string."""

    @pytest.mark.parametrize(
        "msg",
        [None, "", 123, 3.14, True, b"message", ["m"], {"m": 1}],
        ids=[
            "none",
            "empty",
            "int",
            "float",
            "bool",
            "bytes",
            "list",
            "dict",
        ],
    )
    def test_invalid_messages_are_rejected(self, msg):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(ErrorCode.UNKNOWN_FLAG, ("body",), msg)

    @pytest.mark.parametrize(
        "msg", [" ", "\t", "\n", " \t\n "], ids=["space", "tab", "newline", "mixed"]
    )
    def test_whitespace_only_messages_are_rejected(self, msg):
        # Assumption A4: "non-empty" means non-blank.
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(ErrorCode.UNKNOWN_FLAG, ("body",), msg)

    @pytest.mark.parametrize(
        "msg",
        ["x", "m" * 1000, "Corrélation id: corr-42"],
        ids=["single-char", "long", "unicode"],
    )
    def test_valid_messages_are_accepted(self, msg):
        item = ErrorItem(ErrorCode.UNKNOWN_FLAG, ("body",), msg)
        assert item.msg == msg


class TestInternalFamilyRules:
    """Requirement 5: internal items carry no loc and a real message."""

    @pytest.mark.parametrize(
        "code", INTERNAL_CODES, ids=lambda code: code.name
    )
    @pytest.mark.parametrize("loc", NON_EMPTY_LOCS)
    def test_non_empty_loc_is_rejected_for_internal_codes(self, code, loc):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(code, loc, "corr-42")

    @pytest.mark.parametrize(
        "code", INTERNAL_CODES, ids=lambda code: code.name
    )
    @pytest.mark.parametrize("msg", ["", " "], ids=["empty", "blank"])
    def test_empty_or_blank_msg_is_rejected_for_internal_codes(
        self, code, msg
    ):
        with pytest.raises(EXPECTED_INVALID):
            ErrorItem(code, (), msg)


class TestImmutability:
    """Requirement 6: items are frozen."""

    def test_fields_cannot_be_reassigned(self):
        item = ErrorItem(ErrorCode.UNKNOWN_FLAG, ("flags", "giftWrap"), VALID_MSG)
        for attr, value in (
            ("type", ErrorCode.INTERNAL_ERROR),
            ("loc", ()),
            ("msg", "different"),
        ):
            with pytest.raises(AttributeError):
                setattr(item, attr, value)

    def test_new_attributes_cannot_be_added(self):
        item = ErrorItem(ErrorCode.UNKNOWN_FLAG, ("flags",), VALID_MSG)
        with pytest.raises(AttributeError):
            item.correlation_id = "corr-42"


class TestToDict:
    """Requirements 7 and 8: the plain, JSON-ready dictionary form."""

    def test_returns_plain_dict_with_exact_keys(self):
        item = ErrorItem(ErrorCode.UNKNOWN_FLAG, ("flags",), VALID_MSG)
        d = item.to_dict()
        assert type(d) is dict
        assert set(d) == {"type", "loc", "msg"}

    def test_values_are_plain_json_types(self):
        # Assumption A5: plain ``str``/``list`` values, not enum members
        # or tuples.
        item = ErrorItem(ErrorCode.FIXTURE_DATA_NOT_ALLOWED, ("corridorId",), VALID_MSG)
        d = item.to_dict()
        assert type(d["type"]) is str
        assert d["type"] == "FIXTURE_DATA_NOT_ALLOWED"
        assert type(d["loc"]) is list
        assert type(d["msg"]) is str

    def test_loc_is_converted_to_list_preserving_order(self):
        item = ErrorItem(
            ErrorCode.OVERRIDE_MUST_TARGET_RATE,
            ("body", "overrides", 0),
            VALID_MSG,
        )
        assert item.to_dict()["loc"] == ["body", "overrides", 0]

    def test_empty_loc_becomes_empty_list(self):
        item = ErrorItem(ErrorCode.INTERNAL_ERROR, (), "corr-42")
        assert item.to_dict()["loc"] == []

    def test_exact_dict_for_request_item(self):
        item = ErrorItem(
            ErrorCode.CORRIDOR_NOT_AVAILABLE,
            ("corridorId",),
            "Corridor IN-X is not configured.",
        )
        assert item.to_dict() == {
            "type": "CORRIDOR_NOT_AVAILABLE",
            "loc": ["corridorId"],
            "msg": "Corridor IN-X is not configured.",
        }

    def test_exact_dict_for_internal_item(self):
        item = ErrorItem(ErrorCode.INTERNAL_ERROR, (), "corr-42")
        assert item.to_dict() == {
            "type": "INTERNAL_ERROR",
            "loc": [],
            "msg": "corr-42",
        }

    @pytest.mark.parametrize(
        ("code", "loc", "msg"),
        [
            (ErrorCode.UNKNOWN_FLAG, ("flags", "giftWrap"), "Unknown flag."),
            (ErrorCode.INTERNAL_ERROR, (), "corr-42"),
            (
                ErrorCode.OVERRIDE_MUST_TARGET_RATE,
                ("body", "overrides", 0),
                "Amount override on a non-fixed line.",
            ),
        ],
        ids=["request", "internal", "indexed-request"],
    )
    def test_json_round_trip(self, code, loc, msg):
        d = ErrorItem(code, loc, msg).to_dict()
        assert json.loads(json.dumps(d)) == d

    def test_no_mutable_state_is_leaked(self):
        # Assumption A5: mutating a returned dict or list cannot affect
        # the item or a later ``to_dict()`` call.
        item = ErrorItem(ErrorCode.UNKNOWN_FLAG, ("flags", "giftWrap"), VALID_MSG)
        original = {
            "type": "UNKNOWN_FLAG",
            "loc": ["flags", "giftWrap"],
            "msg": VALID_MSG,
        }
        d1 = item.to_dict()
        d1["loc"].append("injected")
        d1["msg"] = "changed"
        assert item.to_dict() == original
        assert item.loc == ("flags", "giftWrap")
        assert item.msg == VALID_MSG


class TestDataclassShape:
    """Requirement 1: exactly the fields ``type``, ``loc`` and ``msg``."""

    def test_dataclass_fields_are_exactly_type_loc_msg_if_dataclass(self):
        # Assumption A7: conditional, so a non-dataclass implementation
        # is not penalised; a dataclass must not carry extra fields.
        item = ErrorItem(ErrorCode.UNKNOWN_FLAG, ("flags",), VALID_MSG)
        if dataclasses.is_dataclass(item):
            names = [field.name for field in dataclasses.fields(item)]
            assert names == ["type", "loc", "msg"]
