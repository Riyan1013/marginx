"""Rate limits for the Studio and AI Analyst endpoints.

Chosen limits (per caller key; see ``clientip`` for the three modes):

Studio (analysis, sensitivity, currencies, latest rate, the cost model preview and its fee presets). These are cheap engine calls,
and Studio recalculates automatically 400 ms after typing stops, with a
sensitivity request after each analysis. Even nonstop typing stays below
about 300 requests a minute, so:
    visitor            600 per minute
    direct             600 per minute, all direct callers together
    shared             6,000 per minute (one Vercel address may carry many visitors)

Bulk check. One request carries up to 50 products and calculates each twice,
so it has its own, much lower limit and never uses up the Studio one:
    visitor            60 per minute (six full files of 500 products)
    direct             the same, for all direct callers together
    shared             600 per minute
The route itself also limits how many batches run at the same time.

AI Analyst (explain). Each request can call Gemini twice (one grounding
correction) and then Groq, so these are strict:
    visitor            5 per 10 minutes, and 30 per UTC day (IPv6: per /64)
    visitor network    20 per 10 minutes, and 80 per UTC day (IPv6: per /48;
                       for IPv4 this is the same address, so the stricter
                       per-visitor limit always applies first)
    direct             the per-visitor limits, for all direct callers together
    shared             30 per hour, and 100 per UTC day
    everyone together  40 per hour, and 200 per UTC day, in every mode

Legends artwork (Cloudflare). On top of the service-wide limits in
finance/legends/artwork.py (4 a minute and 40 a day for everyone):
    visitor            4 per minute, and 10 per UTC day (IPv6: per /64)
    direct             the same, for all direct callers together
    shared             nothing extra: the service-wide limits apply

The global hourly cap means nobody can use up a whole day's AI budget in
one burst. The analyst status check is not limited: it sends nothing to
an AI and is read once per page load.

Windows are fixed and aligned to the clock: minutes, ten minutes, hours, and
the UTC day (reset at 00:00 UTC). A refused request is not counted. Every
accepted explain request counts, including ones the server later rejects.

The counters live in memory in one process. A restart or redeploy resets
them, and two backend instances would each keep their own. That is enough
for one Render instance; a shared store would be needed to scale out.
"""

from __future__ import annotations

import math
import threading
import time
from dataclasses import dataclass
from typing import Callable

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .clientip import CLIENT_IP_HEADER, SECRET_HEADER, Caller, identify


@dataclass(frozen=True)
class Rule:
    scope: str  # "visitor" (IPv6 /64), "network" (IPv6 /48) or "global"
    limit: int
    window: int  # seconds
    message: str  # shown to the user; {limit}, {span} and {wait} are filled in
    code: str = ""  # artwork only: the error code the Legends page understands


MINUTE, HOUR, DAY = 60, 3600, 86400

STUDIO_MESSAGE = (
    "You are recalculating faster than MarginX allows. "
    "Results will update again in {wait}."
)
BULK_MESSAGE = "You have checked many products in a short time. You can continue in {wait}."
AI_SHORT_MESSAGE = (
    "You have reached the AI Analyst limit of {limit} explanations per {span}. "
    "Try again in {wait}. Everything else in MarginX still works."
)
AI_DAY_MESSAGE = (
    "You have reached today's AI Analyst limit of {limit} explanations. "
    "It resets at midnight UTC, in {wait}. Everything else in MarginX still works."
)
AI_GLOBAL_HOUR_MESSAGE = (
    "The AI Analyst is busy: it has reached its hourly limit for all users. "
    "Try again in {wait}. Everything else in MarginX still works."
)
AI_NETWORK_MESSAGE = (
    "Your network has reached the AI Analyst limit of {limit} explanations per {span}. "
    "Try again in {wait}. Everything else in MarginX still works."
)
ART_MINUTE_MESSAGE = "Artwork is limited to {limit} pictures a minute. Try again in {wait}."
ART_DAY_MESSAGE = (
    "You have drawn today's {limit} pictures. New artwork is back after midnight UTC, in {wait}."
)
AI_GLOBAL_DAY_MESSAGE = (
    "The AI Analyst has reached its daily limit for all users. "
    "It resets at midnight UTC, in {wait}. Everything else in MarginX still works."
)

STUDIO_RULES = {
    "visitor": (Rule("visitor", 600, MINUTE, STUDIO_MESSAGE),),
    "direct": (Rule("visitor", 600, MINUTE, STUDIO_MESSAGE),),
    "shared": (Rule("visitor", 6000, MINUTE, STUDIO_MESSAGE),),
}
#: A full file is 500 products in 10 requests, so 60 is six full files a minute.
BULK_RULES = {
    "visitor": (Rule("visitor", 60, MINUTE, BULK_MESSAGE),),
    "direct": (Rule("visitor", 60, MINUTE, BULK_MESSAGE),),
    "shared": (Rule("visitor", 600, MINUTE, BULK_MESSAGE),),
}
AI_GLOBAL_HOUR = Rule("global", 40, HOUR, AI_GLOBAL_HOUR_MESSAGE)
AI_GLOBAL = Rule("global", 200, DAY, AI_GLOBAL_DAY_MESSAGE)
_AI_STRICT = (
    Rule("visitor", 5, 10 * MINUTE, AI_SHORT_MESSAGE),
    Rule("visitor", 30, DAY, AI_DAY_MESSAGE),
    Rule("network", 20, 10 * MINUTE, AI_NETWORK_MESSAGE),
    Rule("network", 80, DAY, AI_NETWORK_MESSAGE),
    AI_GLOBAL_HOUR,
    AI_GLOBAL,
)
AI_RULES = {
    "visitor": _AI_STRICT,
    "direct": _AI_STRICT,
    "shared": (
        Rule("visitor", 30, HOUR, AI_SHORT_MESSAGE),
        Rule("visitor", 100, DAY, AI_DAY_MESSAGE),
        AI_GLOBAL_HOUR,
        AI_GLOBAL,
    ),
}

#: (method, path) -> group. Paths are matched exactly, as routing sees them.
GROUPS: dict[tuple[str, str], str] = {
    ("POST", "/api/v1/studio/analysis"): "studio",
    ("POST", "/api/v1/studio/sensitivity"): "studio",
    ("GET", "/api/v1/studio/currencies"): "studio",
    ("GET", "/api/v1/rates/latest"): "studio",
    ("POST", "/api/v1/cost-model/evaluate"): "studio",
    ("POST", "/api/v1/fee-presets/etsy"): "studio",
    ("POST", "/api/v1/fee-presets/etsy/offsite-ad"): "studio",
    ("GET", "/api/v1/safety/check"): "studio",
    ("POST", "/api/v1/cost-model/bulk"): "bulk",
    ("POST", "/api/v1/analyst/explain"): "ai",
    ("POST", "/api/v1/legends/artwork"): "artwork",
}
_ART_STRICT = (
    Rule("visitor", 4, MINUTE, ART_MINUTE_MESSAGE, code="rate_limited"),
    Rule("visitor", 10, DAY, ART_DAY_MESSAGE, code="visitor_daily_cap"),
)
ARTWORK_RULES = {"visitor": _ART_STRICT, "direct": _ART_STRICT, "shared": ()}
RULES = {"studio": STUDIO_RULES, "bulk": BULK_RULES, "ai": AI_RULES, "artwork": ARTWORK_RULES}

#: Above this many live Studio (or bulk) counters, expired ones are pruned (at most
#: once every PRUNE_EVERY seconds); if still above, that group's counters are dropped.
#: AI and artwork counters are never dropped: they only grow with accepted
#: requests, which the global and service-wide caps hold to a few hundred a day.
MAX_COUNTERS = 50_000
PRUNE_EVERY = 10.0
PRUNED = ("studio", "bulk")


def _span(seconds: int) -> str:
    if seconds % HOUR == 0:
        hours = seconds // HOUR
        return "hour" if hours == 1 else f"{hours} hours"
    minutes = seconds // MINUTE
    return "minute" if minutes == 1 else f"{minutes} minutes"


def _wait(seconds: int) -> str:
    if seconds < 90:
        return f"{seconds} second{'s' if seconds != 1 else ''}"
    minutes = math.ceil(seconds / MINUTE)
    if minutes < 90:
        return f"about {minutes} minutes"
    hours = math.ceil(seconds / HOUR)
    return f"about {hours} hours"


@dataclass(frozen=True)
class Refusal:
    rule: Rule
    retry_after: int

    def message(self) -> str:
        return self.rule.message.format(
            limit=self.rule.limit, span=_span(self.rule.window), wait=_wait(self.retry_after)
        )


class Limiter:
    """Fixed-window counters, safe across threads."""

    def __init__(self, clock: Callable[[], float] = time.time):
        self._clock = clock
        self._lock = threading.Lock()
        # Slot: (rule, key, window, window start). Keyed by the rule itself, so
        # the global caps are one counter whichever mode a caller is in.
        self._counts: dict[str, dict[tuple[Rule, str, int, int], int]] = {group: {} for group in RULES}
        self._last_prune = dict.fromkeys(PRUNED, 0.0)

    def reset(self) -> None:
        with self._lock:
            for counts in self._counts.values():
                counts.clear()
            self._last_prune = dict.fromkeys(PRUNED, 0.0)

    def size(self) -> int:
        return sum(len(counts) for counts in self._counts.values())

    def check(self, group: str, caller: Caller) -> Refusal | None:
        """Count the request, or refuse it without counting it."""
        now = self._clock()
        rules = RULES[group][caller.mode]
        with self._lock:
            counts = self._counts[group]
            slots = []
            for rule in rules:
                start = int(now // rule.window) * rule.window
                key = "*" if rule.scope == "global" else caller.key_for(rule.scope)
                slot = (rule, key, rule.window, start)
                if counts.get(slot, 0) >= rule.limit:
                    retry = max(1, math.ceil(start + rule.window - now))
                    return Refusal(rule, retry)
                slots.append(slot)
            for slot in slots:
                counts[slot] = counts.get(slot, 0) + 1
            if group in PRUNED and len(counts) > MAX_COUNTERS and now - self._last_prune[group] >= PRUNE_EVERY:
                self._prune(group, now)
        return None

    def _prune(self, group: str, now: float) -> None:
        self._last_prune[group] = now
        live = {slot: n for slot, n in self._counts[group].items() if slot[3] + slot[2] > now}
        self._counts[group] = live if len(live) <= MAX_COUNTERS else {}


LIMITER = Limiter()


def reset_limits() -> None:
    """Clear every counter (tests, and nothing else)."""
    LIMITER.reset()


def _route_path(scope: dict) -> str:
    """The path as the app's routes see it, without any root_path prefix."""
    path = scope.get("path", "")
    root = scope.get("root_path", "")
    if root and path.startswith(root):
        path = path[len(root):]
    return path


def install_safety(app: FastAPI, limiter: Limiter | None = None) -> None:
    active = limiter or LIMITER

    @app.get("/api/v1/safety/check", tags=["safety"])
    def safety_check(request: Request) -> dict:
        """Rollout check for the proxy secret. Reports only yes/no facts and
        the mode: never an IP address, and never the secret."""
        client = request.client.host if request.client else None
        return {
            "mode": identify(request.headers, client).mode,
            "proxyHeaderReceived": bool(request.headers.get(SECRET_HEADER)),
            "visitorIpReceived": bool(request.headers.get(CLIENT_IP_HEADER)),
        }

    @app.middleware("http")
    async def rate_limit(request: Request, call_next):
        group = GROUPS.get((request.method, _route_path(request.scope)))
        if group is None:
            return await call_next(request)
        client = request.client.host if request.client else None
        refusal = active.check(group, identify(request.headers, client))
        if refusal is None:
            return await call_next(request)
        headers = {"Retry-After": str(refusal.retry_after)}
        if group == "artwork":
            # The same shape as the artwork service's own errors, so the card
            # keeps its picture or emblem and shows a friendly message.
            return JSONResponse(
                status_code=429,
                content={"detail": {"code": refusal.rule.code, "message": refusal.message()}},
                headers=headers,
            )
        return JSONResponse(
            status_code=429,
            content={
                "detail": refusal.message(),
                "limit": "ai_total" if refusal.rule.scope == "global" else group,
                "retryAfterSeconds": refusal.retry_after,
            },
            headers=headers,
        )
