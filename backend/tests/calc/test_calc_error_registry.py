"""Tests for the M1-2 Task 1 error code registry.

Verifies the approved registry contract:

  * exactly 37 unique canonical codes and no enum aliases;
  * correct family counts (10 / 8 / 2 / 14 / 3);
  * registry completeness and the ``value == name`` invariant;
  * immutability of the registry and of every ``CodeSpec``;
  * compatibility with the M1-1 money constants (single definition of
    the three decimal-grammar wire strings);
  * no circular imports and no prohibited (legacy) dependencies,
    checked in fresh interpreters so this session's own imports cannot
    mask a violation.

Run from ``backend/`` exactly like the legacy suite:

    python -m pytest tests/calc/test_calc_error_registry.py
"""

from __future__ import annotations

import dataclasses
import json
import os
import subprocess
import sys
from pathlib import Path
from types import MappingProxyType

import pytest

from finance.calc.errors import (
    REGISTRY,
    CodeSpec,
    ErrorCode,
    ErrorFamily,
    all_codes,
    codes_in_family,
    get_spec,
    is_registered,
    validate_registry,
)
from finance.calc.errors import registry as registry_module
from finance.calc.money import errors as money_errors

EXPECTED_TOTAL = 37

EXPECTED_FAMILY_COUNTS = {
    ErrorFamily.STATUS_REASON: 10,
    ErrorFamily.WARNING: 8,
    ErrorFamily.RUN_PARITY: 2,
    ErrorFamily.REQUEST_ERROR: 14,
    ErrorFamily.INTERNAL_ERROR: 3,
}

#: backend/ = parents[2] of backend/tests/calc/test_calc_error_registry.py
BACKEND_DIR = Path(__file__).resolve().parents[2]

REQUIRED_PUBLIC_API = {
    "ErrorCode",
    "ErrorFamily",
    "CodeSpec",
    "REGISTRY",
    "get_spec",
    "is_registered",
    "all_codes",
    "codes_in_family",
    "validate_registry",
}


class TestRegistryIntegrity:
    def test_validate_registry_passes(self):
        assert validate_registry() is None

    def test_exactly_37_unique_codes(self):
        values = [member.value for member in ErrorCode]
        assert len(ErrorCode) == EXPECTED_TOTAL
        assert len(REGISTRY) == EXPECTED_TOTAL
        assert len(all_codes()) == EXPECTED_TOTAL
        assert len(set(values)) == EXPECTED_TOTAL

    def test_no_enum_aliases(self):
        # Aliases would appear as extra __members__ entries pointing at
        # existing members without raising len(ErrorCode).
        assert len(ErrorCode.__members__) == len(ErrorCode) == EXPECTED_TOTAL

    def test_member_value_equals_name(self):
        for member in ErrorCode:
            assert member.value == member.name

    def test_registry_complete_in_both_directions(self):
        assert set(ErrorCode) == set(REGISTRY)
        assert all(isinstance(key, ErrorCode) for key in REGISTRY)
        for key, spec in REGISTRY.items():
            assert spec.code == key

    def test_specs_are_well_formed(self):
        for spec in REGISTRY.values():
            assert isinstance(spec, CodeSpec)
            assert isinstance(spec.code, ErrorCode)
            assert isinstance(spec.family, ErrorFamily)
            assert spec.description
            assert spec.description == spec.description.strip()

    def test_enums_are_strenums(self):
        assert issubclass(ErrorCode, str)
        assert issubclass(ErrorFamily, str)
        assert isinstance(ErrorCode.FIXTURE_DATA, str)

    def test_public_api_surface(self):
        from finance.calc import errors as pkg

        assert set(pkg.__all__) == REQUIRED_PUBLIC_API
        for name in REQUIRED_PUBLIC_API:
            assert getattr(pkg, name) is not None
        # The bare money constants are deliberately NOT re-exported from
        # this package; finance.calc.money.errors stays their only home.
        for constant in (
            "INVALID_DECIMAL",
            "SCALE_EXCEEDED",
            "AMOUNT_OUT_OF_RANGE",
        ):
            assert not hasattr(pkg, constant)


class TestSpecsTable:
    """The ``_SPECS`` source table and its duplicate-proof consumption."""

    def test_specs_hold_exactly_37_unique_codes(self):
        specs = registry_module._SPECS
        assert len(specs) == EXPECTED_TOTAL
        codes = [spec.code for spec in specs]
        assert len(set(codes)) == EXPECTED_TOTAL
        assert set(codes) == set(ErrorCode)

    def test_registry_is_the_duplicate_proof_build_of_specs(self):
        rebuilt = registry_module._build_registry(registry_module._SPECS)
        assert rebuilt == dict(REGISTRY)

    def test_build_registry_rejects_duplicate_codes(self):
        specs = registry_module._SPECS
        # Extra entry appended: 38 entries, first code twice.
        with pytest.raises(RuntimeError, match="duplicate CodeSpec"):
            registry_module._build_registry(specs + (specs[0],))
        # Same-length variant: entry 1 replaced by a copy of entry 0.
        duplicated = specs[:1] + specs[:1] + specs[2:]
        assert len(duplicated) == len(specs)
        with pytest.raises(RuntimeError, match="duplicate CodeSpec"):
            registry_module._build_registry(duplicated)


class TestFamilies:
    def test_family_counts(self):
        for family, expected in EXPECTED_FAMILY_COUNTS.items():
            assert len(codes_in_family(family)) == expected
        assert sum(EXPECTED_FAMILY_COUNTS.values()) == EXPECTED_TOTAL

    def test_family_lookup_accepts_plain_strings(self):
        assert codes_in_family("status_reason") == codes_in_family(
            ErrorFamily.STATUS_REASON
        )
        with pytest.raises(ValueError):
            codes_in_family("not_a_family")

    def test_every_family_represented(self):
        assert {spec.family for spec in REGISTRY.values()} == set(
            ErrorFamily
        )

    def test_families_partition_all_codes(self):
        seen = []
        for family in ErrorFamily:
            members = codes_in_family(family)
            assert members, family
            seen.extend(members)
        assert len(seen) == EXPECTED_TOTAL
        assert set(seen) == set(ErrorCode)


class TestLookups:
    def test_get_spec_by_member_and_by_string(self):
        spec = get_spec(ErrorCode.FIXTURE_DATA)
        assert spec is get_spec("FIXTURE_DATA")
        assert spec.code is ErrorCode.FIXTURE_DATA
        assert spec.family is ErrorFamily.STATUS_REASON
        assert "fixture" in spec.description.lower()

    def test_get_spec_rejects_unknown_values(self):
        for bad in ("NOT_A_CODE", "invalid_decimal", "FIXTURE_DATA ", ""):
            with pytest.raises(ValueError):
                get_spec(bad)

    def test_is_registered_variants(self):
        assert is_registered(ErrorCode.MISSING_INPUT)
        assert is_registered("INTERNAL_ERROR")
        assert not is_registered("internal_input")  # never transformed
        assert not is_registered("INTERNAL_ERROR ")
        assert not is_registered("NOT_A_CODE")
        assert not is_registered(None)
        assert not is_registered(123)

    @pytest.mark.parametrize(
        "bad",
        [
            None,
            123,
            -1,
            0,
            3.14,
            True,
            False,
            [],
            ["MISSING_INPUT"],
            {},
            {"code": "MISSING_INPUT"},
            set(),
            b"MISSING_INPUT",
            bytearray(),
            object(),
            ErrorCode,  # the class itself, not a member
            ErrorFamily.WARNING,  # a family value is never a code
        ],
    )
    def test_is_registered_returns_false_for_invalid_types(self, bad):
        # is_registered is total: any non-code input yields False and
        # never raises TypeError (or anything else).
        assert is_registered(bad) is False

    def test_all_codes_returns_stable_unique_tuple(self):
        first = all_codes()
        assert isinstance(first, tuple)
        assert len(set(first)) == len(first) == EXPECTED_TOTAL
        assert all_codes() == first
        assert first[0] is ErrorCode.MISSING_INPUT
        assert first[-1] is ErrorCode.INVARIANT_VIOLATION

    def test_codes_in_family_membership_consistent(self):
        for family in ErrorFamily:
            for code in codes_in_family(family):
                assert get_spec(code).family is family


class TestWireBehaviour:
    """Codes must cross the wire as their bare UPPER_SNAKE strings."""

    def test_str_and_fstring_render_bare_code(self):
        assert str(ErrorCode.MISSING_INPUT) == "MISSING_INPUT"
        assert f"{ErrorCode.FX_STALE}" == "FX_STALE"

    def test_json_dumps_renders_bare_code(self):
        assert json.dumps(ErrorCode.INVALID_DECIMAL) == '"INVALID_DECIMAL"'
        payload = {
            "detail": [{"type": ErrorCode.MISSING_INPUT, "loc": [], "msg": "x"}]
        }
        assert json.loads(json.dumps(payload))["detail"][0]["type"] == (
            "MISSING_INPUT"
        )

    def test_interchangeable_with_plain_strings_as_dict_keys(self):
        by_money_constant = {money_errors.INVALID_DECIMAL: "grammar"}
        assert by_money_constant[ErrorCode.INVALID_DECIMAL] == "grammar"
        by_member = {ErrorCode.SCALE_EXCEEDED: "scale"}
        assert by_member[money_errors.SCALE_EXCEEDED] == "scale"


class TestMoneyCompatibility:
    def test_grammar_codes_equal_money_constants(self):
        assert ErrorCode.INVALID_DECIMAL == money_errors.INVALID_DECIMAL
        assert ErrorCode.SCALE_EXCEEDED == money_errors.SCALE_EXCEEDED
        assert ErrorCode.AMOUNT_OUT_OF_RANGE == (
            money_errors.AMOUNT_OUT_OF_RANGE
        )

    def test_value_lookup_accepts_money_constants(self):
        assert (
            ErrorCode(money_errors.INVALID_DECIMAL)
            is ErrorCode.INVALID_DECIMAL
        )
        assert (
            ErrorCode(money_errors.SCALE_EXCEEDED) is ErrorCode.SCALE_EXCEEDED
        )
        assert (
            ErrorCode(money_errors.AMOUNT_OUT_OF_RANGE)
            is ErrorCode.AMOUNT_OUT_OF_RANGE
        )

    def test_money_exception_codes_resolve(self):
        cases = {
            money_errors.InvalidDecimalError: ErrorCode.INVALID_DECIMAL,
            money_errors.ScaleExceededError: ErrorCode.SCALE_EXCEEDED,
            money_errors.AmountOutOfRangeError: (
                ErrorCode.AMOUNT_OUT_OF_RANGE
            ),
        }
        for exc_type, member in cases.items():
            exc = exc_type()
            assert exc.code is not None
            assert ErrorCode(exc.code) is member
            assert is_registered(exc.code)
            assert get_spec(exc.code).code is member

    def test_internal_money_errors_have_no_code(self):
        for exc_type in (
            money_errors.RoundingModeError,
            money_errors.UnknownCurrencyError,
        ):
            assert exc_type().code is None
        assert not is_registered(None)


class TestImmutability:
    def test_registry_is_read_only(self):
        assert isinstance(REGISTRY, MappingProxyType)
        spec = REGISTRY[ErrorCode.MISSING_INPUT]
        with pytest.raises(TypeError):
            REGISTRY[ErrorCode.MISSING_INPUT] = spec
        with pytest.raises(TypeError):
            del REGISTRY[ErrorCode.MISSING_INPUT]
        for mutator in ("clear", "pop", "popitem", "setdefault", "update"):
            assert not hasattr(REGISTRY, mutator)

    def test_code_specs_are_frozen(self):
        spec = get_spec(ErrorCode.FIXTURE_DATA)
        assert dataclasses.is_dataclass(spec)
        with pytest.raises(dataclasses.FrozenInstanceError):
            spec.code = ErrorCode.MISSING_INPUT
        with pytest.raises(dataclasses.FrozenInstanceError):
            spec.family = ErrorFamily.WARNING
        with pytest.raises(dataclasses.FrozenInstanceError):
            spec.description = "changed"

    def test_result_containers_are_tuples(self):
        assert isinstance(all_codes(), tuple)
        assert isinstance(codes_in_family(ErrorFamily.WARNING), tuple)


class TestValidateRegistryChecker:
    def test_detects_missing_entry(self, monkeypatch):
        broken = dict(REGISTRY)
        broken.pop(ErrorCode.FIXTURE_DATA)
        monkeypatch.setattr(registry_module, "REGISTRY", broken)
        with pytest.raises(RuntimeError, match="registry integrity"):
            validate_registry()

    def test_detects_foreign_key(self, monkeypatch):
        broken = dict(REGISTRY)
        broken["BOGUS_CODE"] = get_spec(ErrorCode.MISSING_INPUT)
        monkeypatch.setattr(registry_module, "REGISTRY", broken)
        with pytest.raises(RuntimeError, match="not ErrorCode members"):
            validate_registry()

    def test_detects_wrong_specs_entry_count(self, monkeypatch):
        specs = registry_module._SPECS
        monkeypatch.setattr(registry_module, "_SPECS", specs[:-1])
        with pytest.raises(RuntimeError, match="36 entries"):
            validate_registry()

    def test_detects_duplicate_specs_entries(self, monkeypatch):
        specs = registry_module._SPECS
        monkeypatch.setattr(registry_module, "_SPECS", specs + (specs[0],))
        with pytest.raises(RuntimeError, match="appears 2 times in _SPECS"):
            validate_registry()

    def test_detects_duplicate_with_missing_specs_entry(self, monkeypatch):
        specs = registry_module._SPECS
        # Same length: NO_MATCHING_RULE's spec replaced by a second copy
        # of MISSING_INPUT's.
        broken = specs[:1] + specs[:1] + specs[2:]
        monkeypatch.setattr(registry_module, "_SPECS", broken)
        with pytest.raises(RuntimeError, match="missing from _SPECS"):
            validate_registry()

    def test_detects_foreign_code_in_specs(self, monkeypatch):
        specs = registry_module._SPECS
        alien = dataclasses.replace(specs[0], code="NOT_A_CODE")
        monkeypatch.setattr(
            registry_module, "_SPECS", (alien,) + specs[1:]
        )
        with pytest.raises(RuntimeError, match="not an ErrorCode member"):
            validate_registry()


class TestImportBoundaries:
    """E1 dependency rules, checked in fresh interpreters.

    A fresh interpreter is required because this very test session
    imports money and the registry, which would mask either violation.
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

    def test_registry_import_loads_money_and_no_legacy_modules(self):
        out = self._run_python(
            "import sys\n"
            "import finance.calc.errors\n"
            "mods = sorted(m for m in sys.modules if m.startswith('finance'))\n"
            "print('\\n'.join(mods))\n"
        )
        loaded = set(out.split())
        assert "finance.calc.errors" in loaded
        assert "finance.calc.errors.codes" in loaded
        assert "finance.calc.errors.registry" in loaded
        assert "finance.calc.money" in loaded
        assert "finance.calc.money.errors" in loaded
        for legacy in ("finance.engine", "finance.schemas", "finance.routes"):
            assert legacy not in loaded

    def test_money_import_does_not_load_registry(self):
        out = self._run_python(
            "import sys\n"
            "import finance.calc.money\n"
            "print(sum(1 for m in sys.modules"
            " if m.startswith('finance.calc.errors')))\n"
        )
        assert out.strip() == "0"
