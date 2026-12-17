"""The HTTP error-envelope builders (M1-2 Task 3).

Standard library only (E1). Building on Task 1 (the registry, the
single source of truth for codes and families) and Task 2 (the
validated, immutable :class:`~finance.calc.errors.models.ErrorItem`),
this module provides the envelope pipeline:

  * :func:`build_envelope` serialises validated items into the CA-4
    wire shape ``{"detail": [item, ...]}``;
  * :func:`build_server_error_envelope` builds the single-item 500
    envelope from an internal code and a correlation id;
  * :func:`status_for` derives the HTTP status a list of items must
    be served with.

Status rules (approved M1-2 plan):

  * a request-error envelope -- one or more ``REQUEST_ERROR`` items --
    is served as 422;
  * an internal-error envelope is exactly one ``INTERNAL_ERROR``
    item, served as 500;
  * a list that mixes families or carries more than one internal item
    corresponds to no servable response: both :func:`build_envelope`
    and :func:`status_for` reject it, so an envelope that maps to no
    HTTP status is never built.

Every invalid input raises :class:`ValueError`, exactly as invalid
``ErrorItem`` construction does. The output is plain JSON-compatible
data: one key ``detail`` and, per item, exactly ``type``, ``loc`` and
``msg`` -- never ``input`` or ``ctx`` -- in fresh containers that
share no mutable state with the items or with earlier results.

The HTTP layer is deliberately untouched: no FastAPI, Pydantic or
other framework import, and the existing shared handler is not
modified. Wiring these builders into responses is later work, and the
package's ``__init__`` is unchanged: the builders are reached through
``finance.calc.errors.envelope``.
"""

from __future__ import annotations

from .codes import ErrorCode, ErrorFamily
from .models import ErrorItem
from .registry import get_spec, is_registered

__all__ = [
    "build_envelope",
    "build_server_error_envelope",
    "status_for",
]

#: HTTP status for a request-error envelope.
_STATUS_REQUEST_ERROR = 422

#: HTTP status for the internal-error envelope.
_STATUS_INTERNAL_ERROR = 500


def _as_items(items: object) -> tuple[ErrorItem, ...]:
    """Validate ``items`` and return it as a plain tuple.

    ``items`` must be a ``list`` or ``tuple`` whose elements are all
    :class:`ErrorItem` instances. Anything else -- a bare item, a
    generator, a set, a dict (including an already-built envelope) or
    a string -- raises ``ValueError``.
    """
    if not isinstance(items, (list, tuple)):
        raise ValueError(
            "envelope items must be a list or tuple of ErrorItem"
            " (wrap a single item in a list), got"
            f" {type(items).__name__}"
        )
    for position, item in enumerate(items):
        if not isinstance(item, ErrorItem):
            raise ValueError(
                f"envelope items[{position}] must be an ErrorItem, got"
                f" {type(item).__name__}"
            )
    return tuple(items)


def _composition_family(items: tuple[ErrorItem, ...]) -> ErrorFamily:
    """Check the family composition of a non-empty item list.

    Return the one family every item belongs to. Raise
    ``ValueError`` for an empty list (no HTTP status exists for it),
    for a mixed-family list, for more than one internal item, or --
    defensively, since ``ErrorItem`` construction already forbids it
    -- for a family outside the two HTTP-error families.
    """
    if not items:
        raise ValueError(
            "an empty item list has no HTTP error status: 422 and 500"
            " both need at least one item"
        )
    families = {get_spec(item.type).family for item in items}
    if len(families) > 1:
        raise ValueError(
            "an error envelope cannot mix families, got: "
            + ", ".join(sorted(family.value for family in families))
        )
    (family,) = families
    if family is ErrorFamily.INTERNAL_ERROR:
        if len(items) != 1:
            raise ValueError(
                "an internal-error envelope carries exactly one item,"
                f" got {len(items)}"
            )
    elif family is not ErrorFamily.REQUEST_ERROR:
        raise ValueError(
            f"family {family.value!r} never appears in an error envelope"
        )
    return family


def build_envelope(
    items: list[ErrorItem] | tuple[ErrorItem, ...],
) -> dict[str, list[dict[str, object]]]:
    """Return the CA-4 wire envelope ``{"detail": [...]}`` for ``items``.

    The items are serialised through :meth:`ErrorItem.to_dict` in
    input order. An empty list is supported and yields
    ``{"detail": []}``. A non-empty list must be servable: all items
    from one family, and at most one internal item, or ``ValueError``
    is raised.

    The result is a fresh, plain, JSON-compatible ``dict``; mutating
    it cannot affect the items or any later call.
    """
    checked = _as_items(items)
    if checked:
        _composition_family(checked)
    return {"detail": [item.to_dict() for item in checked]}


def status_for(items: list[ErrorItem] | tuple[ErrorItem, ...]) -> int:
    """Return the HTTP status ``items`` must be served with.

    422 for a request-error list, 500 for a single-item internal-error
    list. Raise ``ValueError`` for an empty list, a mixed-family list,
    more than one internal item, or an invalid ``items`` value.
    """
    family = _composition_family(_as_items(items))
    if family is ErrorFamily.INTERNAL_ERROR:
        return _STATUS_INTERNAL_ERROR
    return _STATUS_REQUEST_ERROR


def build_server_error_envelope(
    code: ErrorCode | str, correlation_id: str
) -> dict[str, list[dict[str, object]]]:
    """Return the single-item 500 envelope for ``code``.

    ``code`` must be one of the three ``INTERNAL_ERROR``-family codes
    (``INTERNAL_ERROR``, ``CALCULATION_ERROR``,
    ``INVARIANT_VIOLATION``), given as a member or its canonical wire
    string, matched case-sensitively. ``correlation_id`` must be a
    non-blank string and becomes the item's entire message, verbatim:
    the envelope leaks no diagnostic detail (CA-4). The item's ``loc``
    is empty.

    Raises:
        ValueError: if ``code`` is not an internal-family code, or
            ``correlation_id`` is not a non-blank string.
    """
    if not is_registered(code):
        raise ValueError(
            "server-error code must be a registered error code or its"
            f" canonical wire string, got {code!r}"
        )
    spec = get_spec(code)
    if spec.family is not ErrorFamily.INTERNAL_ERROR:
        raise ValueError(
            "server-error code must belong to the INTERNAL_ERROR"
            f" family, got {spec.code.name} of family"
            f" {spec.family.value!r}"
        )
    if not isinstance(correlation_id, str):
        raise ValueError(
            "correlation_id must be a string, got"
            f" {type(correlation_id).__name__}"
        )
    if not correlation_id.strip():
        raise ValueError("correlation_id must not be empty or whitespace-only")
    item = ErrorItem(spec.code, (), correlation_id)
    return {"detail": [item.to_dict()]}
