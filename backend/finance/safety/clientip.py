"""Who is calling: the visitor's IP, and whether it can be trusted.

Path of a request: browser -> Vercel (Next.js) -> Render (FastAPI).

* Vercel sets ``x-real-ip`` / ``x-forwarded-for`` to the visitor's IP and
  forwards them to the rewrite origin (vercel.com/docs/rewrites,
  "Identifying the visitor at your origin"). Anyone can also call Render
  directly and send any ``x-forwarded-for`` they like, so those headers prove
  nothing on their own.
* The Next.js proxy (``proxy.ts``) therefore copies Vercel's visitor IP into
  ``x-marginx-client-ip`` and adds ``x-marginx-proxy-secret`` with the value of
  the ``MARGINX_PROXY_SECRET`` environment variable. The backend trusts the
  visitor IP only when that secret matches its own ``MARGINX_PROXY_SECRET``.
  The backend may hold several comma-separated values, so the secret can be
  rotated without downtime. Surrounding spaces and newlines are ignored.

Three modes:

``visitor``  The secret is configured and matches: the key is the visitor IP.
             IPv6 is grouped by /64 (one household or customer). The AI
             Analyst also has a looser limit per /48, because one person can
             easily hold a whole /56 or /48 and rotate through its /64s.
             IPv4-mapped IPv6 (::ffff:a.b.c.d) counts as the IPv4 address.
``direct``   The secret is configured but missing or wrong: a direct caller,
             since real visitors always arrive with the secret. All direct
             callers share one key, so rotating any header cannot escape the
             limits, and no real visitor is ever in this bucket.
``shared``   No secret is configured on the backend (the default until it is
             set). Visitors cannot be told apart, so the key is the connecting
             address (see ``peer_address``), which may be a Vercel address
             shared by many visitors. Limits in this mode are generous so
             normal users are not blocked; the global AI caps still apply.

The secret's value is never logged, returned or stored.
"""

from __future__ import annotations

import hmac
import ipaddress
import os
from dataclasses import dataclass
from typing import Literal, Mapping

SECRET_ENV = "MARGINX_PROXY_SECRET"
SECRET_HEADER = "x-marginx-proxy-secret"
CLIENT_IP_HEADER = "x-marginx-client-ip"

Mode = Literal["visitor", "direct", "shared"]


@dataclass(frozen=True)
class Caller:
    mode: Mode
    key: str  # per-visitor limits count against this (IPv6: the /64)
    wide_key: str = ""  # the looser per-network limits (IPv6: the /48)

    def key_for(self, scope: str) -> str:
        return (self.wide_key or self.key) if scope == "network" else self.key


def normalise_ip(value: str | None, ipv6_prefix: int = 64) -> str | None:
    """A canonical IP string, IPv6 cut to its network, or None if invalid."""
    if not value:
        return None
    try:
        address = ipaddress.ip_address(value.strip().split("%", 1)[0])
        if isinstance(address, ipaddress.IPv6Address):
            if address.ipv4_mapped is not None:
                return str(address.ipv4_mapped)
            return str(ipaddress.IPv6Network(f"{address}/{ipv6_prefix}", strict=False))
        return str(address)
    except ValueError:
        return None


def peer_address(headers: Mapping[str, str], connection_host: str | None) -> str:
    """The address that connected to the backend's host, as best known.

    Render's front proxy is expected to append the connecting address as the
    last ``x-forwarded-for`` entry, so the last entry is the one a caller
    cannot choose. Without the header, the socket peer is used. This could
    not be confirmed from Render's documentation, which is why trusted
    visitor IPs come only through the shared secret, and why the global AI
    caps apply in every mode.
    """
    forwarded = headers.get("x-forwarded-for", "")
    entries = [entry.strip() for entry in forwarded.split(",") if entry.strip()]
    if entries:
        last = normalise_ip(entries[-1])
        if last:
            return last
    return normalise_ip(connection_host) or (connection_host or "unknown")


def configured_secrets(env: Mapping[str, str]) -> list[str]:
    return [part.strip() for part in env.get(SECRET_ENV, "").split(",") if part.strip()]


def identify(
    headers: Mapping[str, str],
    connection_host: str | None,
    environ: Mapping[str, str] | None = None,
) -> Caller:
    env = os.environ if environ is None else environ
    secrets = configured_secrets(env)
    if not secrets:
        peer = peer_address(headers, connection_host)
        return Caller("shared", f"peer:{peer}")
    sent = headers.get(SECRET_HEADER, "").strip().encode("utf-8")
    matched = False
    for secret in secrets:  # compare with every value, in constant time each
        matched |= bool(sent) and hmac.compare_digest(sent, secret.encode("utf-8"))
    if matched:
        raw = headers.get(CLIENT_IP_HEADER)
        visitor = normalise_ip(raw)
        if visitor:
            return Caller("visitor", f"ip:{visitor}", f"net:{normalise_ip(raw, 48)}")
    return Caller("direct", "direct:all")
