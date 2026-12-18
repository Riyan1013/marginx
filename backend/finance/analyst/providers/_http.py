"""Shared HTTP call for the REST adapters: one POST, errors mapped to provider errors."""

from __future__ import annotations

from typing import Any

import httpx

from .base import ProviderFailedError, ProviderUnavailableError

REQUEST_TIMEOUT_SECONDS = 60.0


def post_json(
    *,
    label: str,
    url: str,
    headers: dict[str, str],
    body: dict[str, Any],
    transport: httpx.BaseTransport | None = None,
) -> dict[str, Any]:
    """POST JSON and return the decoded JSON body, or raise a provider error.

    401/403 -> unavailable (credentials rejected). Any other non-2xx, a timeout
    or a network error -> failed. Messages carry the status code only, never the
    response body or headers (which could echo a key).
    """
    try:
        with httpx.Client(timeout=REQUEST_TIMEOUT_SECONDS, transport=transport) as client:
            response = client.post(url, headers=headers, json=body)
    except httpx.TimeoutException as exc:
        raise ProviderFailedError(f"{label} timed out.", retryable=True) from exc
    except httpx.HTTPError as exc:
        raise ProviderFailedError(f"Could not reach {label}.", retryable=True) from exc

    status = response.status_code
    if status in (401, 403):
        raise ProviderUnavailableError(f"{label} rejected the API key ({status}).")
    if status == 429:
        raise ProviderFailedError(f"{label} rate limit reached (429).", retryable=True)
    if status >= 500:
        raise ProviderFailedError(f"{label} is temporarily unavailable ({status}).", retryable=True)
    if status == 400 and _error_code(response) == "json_validate_failed":
        # The model's structured answer broke the JSON schema: a fresh attempt usually succeeds.
        raise ProviderFailedError(f"{label} produced an answer that did not match the required format (400).", retryable=True)
    if not 200 <= status < 300:
        raise ProviderFailedError(f"{label} returned an error ({status}).")
    try:
        data = response.json()
    except ValueError as exc:
        raise ProviderFailedError(f"{label} returned a response that was not JSON.") from exc
    if not isinstance(data, dict):
        raise ProviderFailedError(f"{label} returned an unexpected response.")
    return data


def _error_code(response: httpx.Response) -> str | None:
    """The machine-readable ``error.code`` of an error body, if any (never the message text)."""
    try:
        data = response.json()
    except ValueError:
        return None
    error = data.get("error") if isinstance(data, dict) else None
    code = error.get("code") if isinstance(error, dict) else None
    return code if isinstance(code, str) else None
