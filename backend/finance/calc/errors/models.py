"""The ``ErrorItem`` model: one entry of an HTTP error envelope (M1-2 Task 2).

Standard library only (E1). This module depends on nothing outside the
``finance.calc.errors`` package: the codes and the read-only registry
from Task 1 stay the single source of truth, and no new code, family or
catalog entry is introduced here.

An :class:`ErrorItem` is the single item shape of the CA-4 error
envelope::

    {"type": <code>, "loc": [<path...>], "msg": <message>}

Contract (approved M1-2 Task 2 design, pinned by the approved tests in
``backend/tests/calc/test_calc_errors_models.py``):

 1. Fields: ``type``, ``loc`` and ``msg`` only.
 2. ``type`` accepts an :class:`~finance.calc.errors.codes.ErrorCode`
    member or its canonical wire string, matched exactly and
    case-sensitively (CA-5: codes are identifiers and are never
    transformed), and must belong to an HTTP-error family:
    ``REQUEST_ERROR`` (422 envelopes) or ``INTERNAL_ERROR`` (500
    envelopes). The other 20 registered codes, unknown strings and
    non-string values are rejected.
 3. ``loc`` must be a tuple whose elements are strings or integers.
    Booleans are rejected explicitly even though ``bool`` subclasses
    ``int``; floats, ``None``, containers and other objects are
    rejected as segments, and anything that is not a tuple (a list, a
    bare string, ...) is rejected as the ``loc`` value itself.
 4. ``msg`` must be a non-blank string: empty and whitespace-only are
    rejected.
 5. ``INTERNAL_ERROR``-family items must carry an empty ``loc``; their
    message holds only a correlation id.
 6. Items are frozen: no field can be reassigned and no new attribute
    can be added.
 7. :meth:`ErrorItem.to_dict` returns a plain ``dict`` with exactly the
    keys ``type`` (the canonical wire string), ``loc`` (a fresh
    ``list``) and ``msg``: JSON serializable and sharing no mutable
    state with the item or with earlier results.

Every invalid construction raises :class:`ValueError`. The envelope
builder itself is M1-2 step 3 (Task 3) and is deliberately absent, as
is any change to the package's public exports: ``ErrorItem`` is reached
through ``finance.calc.errors.models``.
"""

from __future__ import annotations

from dataclasses import dataclass

from .codes import ErrorCode, ErrorFamily
from .registry import CodeSpec, get_spec, is_registered

__all__ = ["ErrorItem"]

#: The only families whose codes may appear in an HTTP error envelope.
#: This filter narrows the registry; it does not extend it.
_HTTP_ERROR_FAMILIES: frozenset[ErrorFamily] = frozenset(
    {ErrorFamily.REQUEST_ERROR, ErrorFamily.INTERNAL_ERROR}
)


def _resolve_spec(value: object) -> CodeSpec:
    """Return the catalog entry for ``value`` or raise ``ValueError``.

    ``value`` may be an :class:`ErrorCode` member or its canonical wire
    string. ``is_registered`` is total for any input (it returns
    ``False`` for ``None``, numbers, booleans, containers, enum classes
    and every unknown or malformed string), so every rejection below
    surfaces as ``ValueError`` and no ``TypeError`` or ``KeyError``
    can escape an ``ErrorItem`` constructor.
    """
    if not is_registered(value):
        raise ValueError(
            "ErrorItem type must be a registered error code or its"
            f" canonical wire string, got {value!r}"
        )
    spec = get_spec(value)
    if spec.family not in _HTTP_ERROR_FAMILIES:
        raise ValueError(
            f"code {spec.code.name} belongs to family"
            f" {spec.family.value!r}, which never appears in an HTTP"
            " error envelope; only REQUEST_ERROR and INTERNAL_ERROR"
            " codes are allowed"
        )
    return spec


def _checked_loc(value: object, family: ErrorFamily) -> tuple[str | int, ...]:
    """Validate ``value`` as the ``loc`` of an item of ``family``.

    Return it as a plain tuple. The ``loc`` value itself must be a
    tuple; each segment must be a string or an integer, with booleans
    rejected explicitly because ``bool`` subclasses ``int``.
    ``INTERNAL_ERROR``-family items must carry an empty ``loc``.
    """
    if not isinstance(value, tuple):
        raise ValueError(
            "ErrorItem loc must be a tuple of strings and integers, got"
            f" {type(value).__name__}"
        )
    for segment in value:
        if isinstance(segment, bool) or not isinstance(segment, (str, int)):
            raise ValueError(
                "ErrorItem loc segments must be strings or integers, got"
                f" {segment!r} of type {type(segment).__name__}"
            )
    if family is ErrorFamily.INTERNAL_ERROR and value:
        raise ValueError(
            "INTERNAL_ERROR-family items carry no loc; the message holds"
            f" only a correlation id, got loc {value!r}"
        )
    return tuple(value)


def _checked_msg(value: object) -> str:
    """Validate ``value`` as the ``msg`` of an item; return it unchanged."""
    if not isinstance(value, str):
        raise ValueError(
            f"ErrorItem msg must be a string, got {type(value).__name__}"
        )
    if not value.strip():
        raise ValueError("ErrorItem msg must not be empty or whitespace-only")
    return value


@dataclass(frozen=True)
class ErrorItem:
    """One immutable, validated entry of an HTTP error envelope (CA-4).

    The constructor takes the three fields in CA-4 order, positionally
    or by keyword: ``ErrorItem(type, loc, msg)``. ``type`` also accepts
    the canonical wire string, and every invalid construction raises
    :class:`ValueError`.

    Stored forms: ``type`` is always the canonical ``ErrorCode``
    member (never the raw string), ``loc`` is always a plain tuple of
    strings and integers, and ``msg`` is the string exactly as passed.
    Because the dataclass is frozen, those forms cannot change after
    construction; the only escape hatch is the one-time normalisation
    in ``__post_init__`` below.
    """

    #: The error code. The registry is the source of truth for which
    #: codes exist and which family they belong to; only REQUEST_ERROR
    #: and INTERNAL_ERROR codes are accepted here.
    type: ErrorCode

    #: Location path of the error: strings for field names, integers
    #: for list indices. Empty for INTERNAL_ERROR-family items.
    loc: tuple[str | int, ...]

    #: Human-readable message. For INTERNAL_ERROR-family items this
    #: carries only a correlation id, never diagnostic detail.
    msg: str

    def __post_init__(self) -> None:
        spec = _resolve_spec(self.type)
        # Store the canonical forms once, through the documented
        # object.__setattr__ escape hatch for frozen dataclasses: the
        # ErrorCode member (even when a wire string was passed) and a
        # plain tuple. msg needs validation only, so it keeps the value
        # __init__ already stored.
        object.__setattr__(self, "type", spec.code)
        object.__setattr__(
            self, "loc", _checked_loc(self.loc, spec.family)
        )
        _checked_msg(self.msg)

    def to_dict(self) -> dict[str, object]:
        """Return the plain, JSON-ready envelope entry.

        The result is a fresh ``dict`` with exactly the keys ``type``,
        ``loc`` and ``msg``: the code as its canonical wire string
        (``str``), the location as a fresh ``list`` and the message as
        the stored string. Each call builds new containers, so callers
        can mutate the result without affecting the item or any
        earlier or later ``to_dict()`` result.
        """
        return {
            "type": self.type.value,
            "loc": list(self.loc),
            "msg": self.msg,
        }
