"""Tests for the M1-2 Task 3 error-envelope builders.

``finance.calc.errors.envelope`` provides the three builders behind
the CA-4 error envelope::

    build_envelope(items) -> {"detail": [item.to_dict(), ...]}
    build_server_error_envelope(code, correlation_id) -> 500 envelope
    status_for(items) -> 422 | 500

Contract under test (approved M1-2 Task 3 requirements):

 1. ``build_envelope`` returns exactly ``{"detail": [...]}`` -- no
    ``input`` or ``ctx`` key at the envelope level or inside items.
 2. Input order is preserved and an empty list is supported.
 3. Serialization goes through ``ErrorItem.to_dict``.
 4. Invalid item inputs are rejected.
 5. ``build_server_error_envelope`` accepts only ``INTERNAL_ERROR``,
    ``CALCULATION_ERROR`` and ``INVARIANT_VIOLATION``; its envelope
    holds exactly one item with an empty ``loc`` and a ``msg`` equal
    to the correlation id.
 6. Invalid server-error codes and empty or whitespace-only
    correlation ids are rejected.
 7. ``status_for`` returns 422 for request-error lists and 500 for a
    valid single-item internal-error list.
 8. Mixed request/internal lists and multi-item internal lists are
    rejected.
 9. Output is plain JSON-compatible data; ``json.dumps`` works.

Pinned assumptions (see the Task 3 delivery report; each one is a
documented switch point):

 A1 Every invalid input raises ``ValueError`` (matching Task 2 A1);
    ``EXPECTED_INVALID`` is the single switch point.
 A2 ``items`` must be a ``list`` or ``tuple`` of ``ErrorItem``
    instances. A bare item, a generator, a set, a dict (including an
    already-built envelope) or a string is rejected; so is any
    element that is not an ``ErrorItem`` (a ``to_dict()`` dict is not
    accepted).
 A3 The server-error ``code`` accepts an ``ErrorCode`` member or its
    canonical wire string, case-sensitively (mirroring the registry
    and ``ErrorItem``).
 A4 ``build_envelope`` enforces the same composition rules as
    ``status_for``: a non-empty list must be single-family and carry
    at most one internal item, so an envelope that maps to no HTTP
    status is never built. ``build_envelope([])`` still yields
    ``{"detail": []}``; ``status_for([])`` raises, because no HTTP
    status exists for an empty error envelope.
 A5 ``correlation_id`` must be a non-blank string and is stored
    verbatim, with no stripping: ``" corr-42 "`` is accepted and
    preserved.
 A6 Every call returns fresh plain containers; results share no
    mutable state with the items or with earlier results.
 A7 ``status_for`` returns a plain ``int``.
 A8 The envelope module imports nothing outside the standard library
    and ``finance.calc.errors`` (checked in a fresh interpreter).

Run from ``backend/``::

    python -m pytest tests/calc/test_calc_errors_envelope.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from finance.calc.errors import (
    ErrorCode,
    ErrorFamily,
    all_codes,
    codes_in_family,
)
from finance.calc.errors.envelope import (
    build_envelope,
    build_server_error_envelope,
    status_for,
)
from finance.calc.errors.models import ErrorItem

#: Single switch point for the invalid-input exception type (A1).
EXPECTED_INVALID = ValueError

#: The registry is the source of truth for which codes exist.
REQUEST_CODES = codes_in_family(ErrorFamily.REQUEST_ERROR)
INTERNAL_CODES = codes_in_family(ErrorFamily.INTERNAL_ERROR)
OTHER_CODES = tuple(
    code for code in all_codes() if code not in REQUEST_CODES + INTERNAL_CODES
)

#: Counts as of the approved M1-2 Task 1 registry (37 codes total).
EXPECTED_REQUEST_COUNT = 14
EXPECTED_INTERNAL_COUNT = 3
EXPECTED_OTHER_COUNT = 20

VALID_MSG = "A perfectly valid message."
CORRELATION_ID = "corr-42"

#: backend/ = parents[2] of backend/tests/calc/test_calc_errors_envelope.py
BACKEND_DIR = Path(__file__).resolve().parents[2]


def request_item(
    code: ErrorCode = ErrorCode.UNKNOWN_FLAG,
    loc: tuple[str | int, ...] = ("body",),
    msg: str = VALID_MSG,
) -> ErrorItem:
    """Build a request-error item with sensible defaults."""
    return ErrorItem(code, loc, msg)


def internal_item(
    code: ErrorCode = ErrorCode.INTERNAL_ERROR,
    msg: str = CORRELATION_ID,
) -> ErrorItem:
    """Build a single internal-error item."""
    return ErrorItem(code, (), msg)


#: Containers that are not acceptable ``items`` values (A2).
INVALID_CONTAINERS = (
    (None, "none"),
    (42, "int"),
    ("UNKNOWN_FLAG", "string"),
    ({"detail": []}, "envelope-dict"),
    (b"items", "bytes"),
    (request_item(), "single-item"),
    ({request_item()}, "set-of-items"),
)

#: Elements that are not acceptable inside ``items`` (A2).
INVALID_ELEMENTS = (
    (None, "none"),
    (42, "int"),
    ("UNKNOWN_FLAG", "string"),
    ({"type": "UNKNOWN_FLAG", "loc": [], "msg": "m"}, "dict"),
    (request_item().to_dict(), "to-dict-output"),
    (["UNKNOWN_FLAG"], "list"),
    (ErrorFamily.WARNING, "family-member"),
    (ErrorCode.UNKNOWN_FLAG, "code-member"),
    (b"item", "bytes"),
    (object(), "object"),
)

#: Mixed-family lists: no HTTP status exists for any of them (A4).
MIXED_LISTS = (
    ([request_item(), internal_item()], "req-int"),
    ([internal_item(), request_item()], "int-req"),
    (
        [
            request_item(),
            request_item(ErrorCode.UNKNOWN_COMPONENT, ("c", "k")),
            internal_item(),
        ],
        "req-req-int",
    ),
    (
        [
            internal_item(),
            internal_item(ErrorCode.CALCULATION_ERROR),
            request_item(),
        ],
        "int-int-req",
    ),
)

#: Lists with more than one internal item (A4).
MULTI_INTERNAL_LISTS = (
    (
        [internal_item(), internal_item(ErrorCode.CALCULATION_ERROR)],
        "two-different",
    ),
    (
        [
            internal_item(ErrorCode.INTERNAL_ERROR),
            internal_item(ErrorCode.CALCULATION_ERROR),
            internal_item(ErrorCode.INVARIANT_VIOLATION),
        ],
        "all-three",
    ),
    ([internal_item(), internal_item()], "same-instance-twice"),
)


class TestRegistrySets:
    """Guards against silent test shrinkage if the registry changes."""

    def test_code_set_sizes(self):
        assert len(REQUEST_CODES) == EXPECTED_REQUEST_COUNT
        assert len(INTERNAL_CODES) == EXPECTED_INTERNAL_COUNT
        assert len(OTHER_CODES) == EXPECTED_OTHER_COUNT

    def test_internal_codes_are_the_ca4_trio(self):
        assert {code.name for code in INTERNAL_CODES} == {
            "INTERNAL_ERROR",
            "CALCULATION_ERROR",
            "INVARIANT_VIOLATION",
        }


class TestBuildEnvelopeShape:
    """Requirements 1, 2, 3 and 9: the plain ``{"detail": [...]}``."""

    def test_returns_exactly_detail_key(self):
        items = [
            request_item(),
            request_item(ErrorCode.UNKNOWN_COMPONENT, ("components", "k")),
        ]
        envelope = build_envelope(items)
        assert type(envelope) is dict
        assert set(envelope) == {"detail"}
        assert "input" not in envelope
        assert "ctx" not in envelope
        assert type(envelope["detail"]) is list

    def test_items_carry_exactly_type_loc_msg(self):
        envelope = build_envelope(
            [request_item(), request_item(ErrorCode.UNKNOWN_COMPONENT, ("c", 0))]
        )
        for entry in envelope["detail"]:
            assert type(entry) is dict
            assert set(entry) == {"type", "loc", "msg"}
            assert "input" not in entry
            assert "ctx" not in entry

    def test_exact_envelope_for_known_items(self):
        items = [
            request_item(
                ErrorCode.CORRIDOR_NOT_AVAILABLE,
                ("corridorId",),
                "Corridor IN-X is not configured.",
            ),
            request_item(
                ErrorCode.UNKNOWN_FLAG, ("flags", "giftWrap"), "Unknown flag."
            ),
        ]
        assert build_envelope(items) == {
            "detail": [
                {
                    "type": "CORRIDOR_NOT_AVAILABLE",
                    "loc": ["corridorId"],
                    "msg": "Corridor IN-X is not configured.",
                },
                {
                    "type": "UNKNOWN_FLAG",
                    "loc": ["flags", "giftWrap"],
                    "msg": "Unknown flag.",
                },
            ]
        }

    def test_loc_is_converted_to_list(self):
        envelope = build_envelope(
            [
                request_item(
                    ErrorCode.OVERRIDE_MUST_TARGET_RATE,
                    ("body", "overrides", 0),
                )
            ]
        )
        assert envelope["detail"][0]["loc"] == ["body", "overrides", 0]
        assert type(envelope["detail"][0]["loc"]) is list

    def test_preserves_input_order(self):
        items = [
            request_item(ErrorCode.CREDIT_EXCEEDS_TARGET, ("credits", 0), "first"),
            request_item(ErrorCode.UNKNOWN_FLAG, ("flags", "giftWrap"), "second"),
            request_item(
                ErrorCode.OVERRIDE_TARGET_UNKNOWN,
                ("body", "overrides", 1),
                "third",
            ),
        ]
        detail = build_envelope(items)["detail"]
        assert [entry["msg"] for entry in detail] == [
            "first",
            "second",
            "third",
        ]
        assert [entry["type"] for entry in detail] == [
            "CREDIT_EXCEEDS_TARGET",
            "UNKNOWN_FLAG",
            "OVERRIDE_TARGET_UNKNOWN",
        ]

    def test_preserves_order_for_same_code_different_locs(self):
        items = [
            request_item(ErrorCode.UNKNOWN_FLAG, ("flags", "a")),
            request_item(ErrorCode.UNKNOWN_FLAG, ("flags", "b")),
        ]
        detail = build_envelope(items)["detail"]
        assert [entry["loc"] for entry in detail] == [
            ["flags", "a"],
            ["flags", "b"],
        ]

    def test_empty_list_is_supported(self):
        assert build_envelope([]) == {"detail": []}

    def test_empty_tuple_is_supported(self):
        assert build_envelope(()) == {"detail": []}

    def test_tuple_input_matches_list_input(self):
        items = [
            request_item(),
            request_item(ErrorCode.UNKNOWN_COMPONENT, ("c", "k")),
        ]
        assert build_envelope(tuple(items)) == build_envelope(items)

    def test_duplicate_items_are_preserved(self):
        item = request_item()
        detail = build_envelope([item, item])["detail"]
        assert detail == [item.to_dict(), item.to_dict()]

    def test_uses_erroritem_to_dict(self):
        calls: list[ErrorItem] = []

        class SpyItem(ErrorItem):
            def to_dict(self) -> dict[str, object]:
                calls.append(self)
                return super().to_dict()

        items = [
            SpyItem(ErrorCode.UNKNOWN_FLAG, ("flags", "a"), "one"),
            SpyItem(ErrorCode.CREDIT_EXCEEDS_TARGET, ("credits", 0), "two"),
        ]
        envelope = build_envelope(items)
        assert calls == items
        assert envelope["detail"] == [
            {"type": "UNKNOWN_FLAG", "loc": ["flags", "a"], "msg": "one"},
            {
                "type": "CREDIT_EXCEEDS_TARGET",
                "loc": ["credits", 0],
                "msg": "two",
            },
        ]

    def test_returns_fresh_containers(self):
        items = [
            request_item(),
            request_item(ErrorCode.UNKNOWN_COMPONENT, ("c", "k")),
        ]
        expected = build_envelope(items)
        first = build_envelope(items)
        first["detail"].append({"type": "JUNK", "loc": [], "msg": "junk"})
        first["detail"][0]["msg"] = "changed"
        first["detail"][0]["loc"].append("injected")
        assert build_envelope(items) == expected
        assert items[0].msg == VALID_MSG
        assert items[0].loc == ("body",)

    @pytest.mark.parametrize(
        "items",
        [
            [request_item()],
            [
                request_item(),
                request_item(ErrorCode.UNKNOWN_COMPONENT, ("c", "k")),
            ],
            [],
            [internal_item()],
        ],
        ids=["single-request", "multi-request", "empty", "single-internal"],
    )
    def test_json_round_trip(self, items):
        envelope = build_envelope(items)
        assert json.loads(json.dumps(envelope)) == envelope


class TestBuildEnvelopeRejectsInvalidItems:
    """Requirement 4: invalid ``items`` values raise (A1, A2)."""

    @pytest.mark.parametrize(
        "container",
        [value for value, _ in INVALID_CONTAINERS],
        ids=[label for _, label in INVALID_CONTAINERS],
    )
    def test_non_list_containers_are_rejected(self, container):
        with pytest.raises(EXPECTED_INVALID):
            build_envelope(container)

    def test_generator_containers_are_rejected(self):
        def generate():
            yield request_item()

        with pytest.raises(EXPECTED_INVALID):
            build_envelope(generate())

    @pytest.mark.parametrize(
        "element",
        [value for value, _ in INVALID_ELEMENTS],
        ids=[label for _, label in INVALID_ELEMENTS],
    )
    def test_non_item_elements_are_rejected(self, element):
        with pytest.raises(EXPECTED_INVALID):
            build_envelope([request_item(), element])

    def test_first_invalid_element_is_rejected(self):
        with pytest.raises(EXPECTED_INVALID):
            build_envelope([42, request_item()])


class TestBuildEnvelopeComposition:
    """A4: a non-empty envelope must be servable."""

    @pytest.mark.parametrize("code", REQUEST_CODES, ids=lambda code: code.name)
    def test_every_request_code_builds(self, code):
        envelope = build_envelope([request_item(code, ("body",), VALID_MSG)])
        assert envelope["detail"] == [
            {"type": code.value, "loc": ["body"], "msg": VALID_MSG}
        ]

    def test_multiple_request_items_build(self):
        items = [
            request_item(ErrorCode.UNKNOWN_FLAG, ("flags", "giftWrap")),
            request_item(ErrorCode.UNKNOWN_COMPONENT, ("components", "k")),
            request_item(ErrorCode.CREDIT_EXCEEDS_TARGET, ("credits", 0)),
        ]
        assert len(build_envelope(items)["detail"]) == 3

    @pytest.mark.parametrize("code", INTERNAL_CODES, ids=lambda code: code.name)
    def test_every_internal_code_builds_single_item(self, code):
        assert build_envelope([internal_item(code, "corr-7")]) == {
            "detail": [{"type": code.value, "loc": [], "msg": "corr-7"}]
        }

    @pytest.mark.parametrize(
        "items",
        [value for value, _ in MIXED_LISTS],
        ids=[label for _, label in MIXED_LISTS],
    )
    def test_mixed_family_lists_are_rejected(self, items):
        with pytest.raises(EXPECTED_INVALID):
            build_envelope(items)

    @pytest.mark.parametrize(
        "items",
        [value for value, _ in MULTI_INTERNAL_LISTS],
        ids=[label for _, label in MULTI_INTERNAL_LISTS],
    )
    def test_multi_internal_lists_are_rejected(self, items):
        with pytest.raises(EXPECTED_INVALID):
            build_envelope(items)


class TestServerErrorEnvelope:
    """Requirements 5 and 6: the single-item 500 envelope."""

    @pytest.mark.parametrize("code", INTERNAL_CODES, ids=lambda code: code.name)
    def test_each_internal_code_builds_the_exact_envelope(self, code):
        assert build_server_error_envelope(code, CORRELATION_ID) == {
            "detail": [
                {"type": code.value, "loc": [], "msg": CORRELATION_ID}
            ]
        }

    @pytest.mark.parametrize("code", INTERNAL_CODES, ids=lambda code: code.name)
    def test_wire_strings_are_accepted(self, code):
        # A3: member or canonical wire string, case-sensitively.
        envelope = build_server_error_envelope(code.value, CORRELATION_ID)
        assert envelope["detail"][0]["type"] == code.value

    def test_keyword_arguments(self):
        envelope = build_server_error_envelope(
            code=ErrorCode.INTERNAL_ERROR, correlation_id="corr-99"
        )
        assert envelope == {
            "detail": [
                {"type": "INTERNAL_ERROR", "loc": [], "msg": "corr-99"}
            ]
        }

    def test_exactly_one_item_with_empty_loc(self):
        envelope = build_server_error_envelope(
            ErrorCode.CALCULATION_ERROR, "corr-1"
        )
        assert len(envelope["detail"]) == 1
        assert envelope["detail"][0]["loc"] == []
        assert envelope["detail"][0]["msg"] == "corr-1"

    def test_message_is_exactly_the_correlation_id(self):
        # A5: verbatim, no stripping and no decoration.
        envelope = build_server_error_envelope(
            ErrorCode.INTERNAL_ERROR, " corr-42 "
        )
        assert envelope["detail"][0]["msg"] == " corr-42 "

    def test_no_input_or_ctx_keys(self):
        envelope = build_server_error_envelope(ErrorCode.INTERNAL_ERROR, "c")
        assert set(envelope) == {"detail"}
        assert "input" not in envelope
        assert "ctx" not in envelope
        assert set(envelope["detail"][0]) == {"type", "loc", "msg"}

    def test_json_round_trip(self):
        envelope = build_server_error_envelope(
            ErrorCode.INVARIANT_VIOLATION, CORRELATION_ID
        )
        assert json.loads(json.dumps(envelope)) == envelope

    def test_returns_fresh_containers(self):
        code = ErrorCode.INTERNAL_ERROR
        expected = build_server_error_envelope(code, CORRELATION_ID)
        first = build_server_error_envelope(code, CORRELATION_ID)
        first["detail"][0]["msg"] = "changed"
        first["detail"].append("junk")
        assert build_server_error_envelope(code, CORRELATION_ID) == expected

    @pytest.mark.parametrize("code", OTHER_CODES, ids=lambda code: code.name)
    def test_non_internal_registered_codes_are_rejected(self, code):
        with pytest.raises(EXPECTED_INVALID):
            build_server_error_envelope(code, CORRELATION_ID)

    @pytest.mark.parametrize(
        "code",
        [
            "UNKNOWN_FLAG",
            "INTERNAL_ERROR ",
            "internal_error",
            "",
            "NOT_A_CODE",
        ],
        ids=[
            "request-string",
            "trailing-space",
            "lowercase",
            "empty",
            "unknown",
        ],
    )
    def test_invalid_strings_are_rejected(self, code):
        with pytest.raises(EXPECTED_INVALID):
            build_server_error_envelope(code, CORRELATION_ID)

    @pytest.mark.parametrize(
        "code",
        [
            None,
            123,
            3.14,
            True,
            [],
            {},
            b"INTERNAL_ERROR",
            ErrorCode,
            ErrorFamily.WARNING,
            ErrorFamily.INTERNAL_ERROR,
            object(),
        ],
        ids=[
            "none",
            "int",
            "float",
            "bool",
            "list",
            "dict",
            "bytes",
            "errorcode-class",
            "family-member",
            "internal-family-value",
            "object",
        ],
    )
    def test_non_code_values_are_rejected(self, code):
        with pytest.raises(EXPECTED_INVALID):
            build_server_error_envelope(code, CORRELATION_ID)

    @pytest.mark.parametrize(
        "correlation_id",
        [
            None,
            123,
            3.14,
            True,
            b"corr-42",
            [],
            {},
            "",
            " ",
            "\t",
            "\n",
            " \t\n ",
        ],
        ids=[
            "none",
            "int",
            "float",
            "bool",
            "bytes",
            "list",
            "dict",
            "empty",
            "space",
            "tab",
            "newline",
            "mixed-whitespace",
        ],
    )
    def test_invalid_correlation_ids_are_rejected(self, correlation_id):
        with pytest.raises(EXPECTED_INVALID):
            build_server_error_envelope(
                ErrorCode.INTERNAL_ERROR, correlation_id
            )

    @pytest.mark.parametrize(
        "correlation_id",
        ["c", "corr-42", "corrélation-₹-42", "corr-42 with spaces", "c" * 1000],
        ids=["single-char", "typical", "unicode", "inner-spaces", "long"],
    )
    def test_valid_correlation_ids_are_accepted(self, correlation_id):
        envelope = build_server_error_envelope(
            ErrorCode.CALCULATION_ERROR, correlation_id
        )
        assert envelope["detail"][0]["msg"] == correlation_id


class TestStatusFor:
    """Requirements 7 and 8: the 422 / 500 mapping and its rejections."""

    @pytest.mark.parametrize("code", REQUEST_CODES, ids=lambda code: code.name)
    def test_every_request_code_yields_422(self, code):
        status = status_for([request_item(code)])
        assert status == 422
        assert type(status) is int  # A7: a plain int, not an enum.

    def test_multiple_request_items_yield_422(self):
        items = [
            request_item(ErrorCode.UNKNOWN_FLAG, ("flags", "a")),
            request_item(ErrorCode.CREDIT_EXCEEDS_TARGET, ("credits", 0)),
        ]
        assert status_for(items) == 422

    @pytest.mark.parametrize("code", INTERNAL_CODES, ids=lambda code: code.name)
    def test_every_internal_code_yields_500(self, code):
        status = status_for([internal_item(code)])
        assert status == 500
        assert type(status) is int

    def test_tuple_input_is_accepted(self):
        assert status_for((request_item(),)) == 422

    def test_empty_list_is_rejected(self):
        # A4: no HTTP status exists for an empty error envelope.
        with pytest.raises(EXPECTED_INVALID):
            status_for([])

    def test_empty_tuple_is_rejected(self):
        with pytest.raises(EXPECTED_INVALID):
            status_for(())

    @pytest.mark.parametrize(
        "items",
        [value for value, _ in MIXED_LISTS],
        ids=[label for _, label in MIXED_LISTS],
    )
    def test_mixed_family_lists_are_rejected(self, items):
        with pytest.raises(EXPECTED_INVALID):
            status_for(items)

    @pytest.mark.parametrize(
        "items",
        [value for value, _ in MULTI_INTERNAL_LISTS],
        ids=[label for _, label in MULTI_INTERNAL_LISTS],
    )
    def test_multi_internal_lists_are_rejected(self, items):
        with pytest.raises(EXPECTED_INVALID):
            status_for(items)

    @pytest.mark.parametrize(
        "container",
        [value for value, _ in INVALID_CONTAINERS],
        ids=[label for _, label in INVALID_CONTAINERS],
    )
    def test_invalid_containers_are_rejected(self, container):
        with pytest.raises(EXPECTED_INVALID):
            status_for(container)

    @pytest.mark.parametrize(
        "element",
        [None, "UNKNOWN_FLAG", {"type": "UNKNOWN_FLAG", "loc": [], "msg": "m"}],
        ids=["none", "string", "dict"],
    )
    def test_invalid_elements_are_rejected(self, element):
        with pytest.raises(EXPECTED_INVALID):
            status_for([request_item(), element])

    def test_every_buildable_envelope_has_a_status(self):
        # Cross-check of A4: whatever build_envelope accepts (when
        # non-empty) maps to exactly one of the two statuses.
        for items in (
            [request_item()],
            [
                request_item(),
                request_item(ErrorCode.UNKNOWN_COMPONENT, ("c", "k")),
            ],
            [internal_item()],
            [internal_item(ErrorCode.CALCULATION_ERROR, "corr-9")],
        ):
            build_envelope(items)  # must not raise
            assert status_for(items) in (422, 500)


class TestModuleSurface:
    """The envelope module's public API is exactly the three builders."""

    def test_all_is_exactly_the_three_builders(self):
        from finance.calc.errors import envelope as envelope_module

        assert set(envelope_module.__all__) == {
            "build_envelope",
            "build_server_error_envelope",
            "status_for",
        }


class TestImportBoundary:
    """A8: no HTTP framework is imported, checked in a fresh interpreter.

    A fresh interpreter is required because this very test session
    imports pytest and the whole calc package, which would mask a
    framework import inside the envelope module.
    """

    def _run_python(self, source: str) -> str:
        env = {**os.environ, "PYTHONPATH": str(BACKEND_DIR)}
        proc = subprocess.run(
            [sys.executable, "-c", source],
            capture_output=True,
            text=True,
            env=env,
            timeout=60,
        )
        assert proc.returncode == 0, f"import failed:\n{proc.stderr}"
        return proc.stdout

    def test_envelope_imports_no_http_frameworks(self):
        out = self._run_python(
            "import sys\n"
            "import finance.calc.errors.envelope\n"
            "frameworks = sorted(\n"
            "    m for m in sys.modules\n"
            "    if m.split('.')[0] in\n"
            "    ('fastapi', 'pydantic', 'starlette', 'uvicorn', 'httpx')\n"
            ")\n"
            "finance_mods = sorted(\n"
            "    m for m in sys.modules if m.startswith('finance')\n"
            ")\n"
            "print('FRAMEWORKS', frameworks)\n"
            "print('FINANCE', finance_mods)\n"
        )
        assert "FRAMEWORKS []" in out
        assert "finance.calc.errors.envelope" in out
        assert "finance.calc.errors.models" in out
        assert "finance.calc.errors.registry" in out
        assert "finance.calc.money.errors" in out
        for legacy in ("finance.engine", "finance.schemas", "finance.routes"):
            assert legacy not in out
