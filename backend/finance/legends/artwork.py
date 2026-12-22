"""Card artwork from Cloudflare Workers AI (flux-1-schnell, free plan).

Only the product CATEGORY, a short cleaned DESCRIPTION and the fixed art style
are sent. Prices, costs, margins, names and customer details never leave the
server: the request model has no fields for them, and the description is
cleaned down to plain words (no digits, currency signs, e-mail or web
addresses).

Credentials are read from the environment at call time
(CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN). They are never logged or put in
an error message; errors carry a code and a fixed sentence only, because an
httpx error's text can include the request URL, and that URL holds the
account ID.

Free-plan budget: 10,000 neurons a day. flux-1-schnell costs 4.8 neurons per
512x512 tile and 9.6 per step, so one 1024x1024 image at 8 steps is about
4 x 4.8 + 8 x 9.6 = 96 neurons. The daily cap of 40 images (about 3,840
neurons) stays well inside the allowance. Counters are in memory: a restart
resets them, which errs on the side of a few extra images, never a bill,
because the free plan stops at its allowance instead of charging.
"""

from __future__ import annotations

import base64
import logging
import os
import re
import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

import httpx

__all__ = [
    "ARTWORK_MODEL",
    "CATEGORIES",
    "ArtworkError",
    "ArtworkLimiter",
    "ArtworkService",
    "Category",
    "build_prompt",
    "clean_description",
]

logger = logging.getLogger("marginx.legends.artwork")


class _RedactAccountId(logging.Filter):
    """httpx logs every request URL at INFO, and the Cloudflare URL holds the
    account ID. Replace that path segment before any handler sees it."""

    _pattern = re.compile(r"(/client/v4/accounts/)[^/\s\"]+")

    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        redacted = self._pattern.sub(r"\1[redacted]", message)
        if redacted != message:
            record.msg, record.args = redacted, None
        return True


for _name in ("httpx", "httpcore"):
    if not any(isinstance(f, _RedactAccountId) for f in logging.getLogger(_name).filters):
        logging.getLogger(_name).addFilter(_RedactAccountId())

ARTWORK_MODEL = "@cf/black-forest-labs/flux-1-schnell"
PROMPT_VERSION = "art-v3"
REQUEST_TIMEOUT_SECONDS = 12.0
STEPS = 8  # the model's maximum: best detail, still about 96 neurons an image
DAILY_CAP = 40
PER_MINUTE = 4
DESCRIPTION_MAX_CHARS = 60

Category = Literal[
    "leather_fashion",
    "textiles",
    "food_spices",
    "electronics",
    "handicrafts_home",
    "general_trade",
]

# Category -> (label shown in the UI, default subject when there is no description).
CATEGORIES: dict[str, tuple[str, str]] = {
    "leather_fashion": ("Leather and Fashion", "a fine leather fashion accessory"),
    "textiles": ("Textiles", "a folded bolt of rich woven fabric"),
    "food_spices": ("Food and Spices", "an ornate box of exotic spices"),
    "electronics": ("Electronics", "a sleek modern electronic gadget"),
    "handicrafts_home": ("Handicrafts and Home", "a hand-carved decorative home object"),
    "general_trade": ("General Trade", "a sealed merchant's trade chest"),
}

# The approved art direction, phrased for FLUX (which has no negative prompt
# and tends to draw whatever it reads):
#   art-v1 said "card art", "runes", "engraved" and "no text": gibberish
#          lettering on three of five test images.
#   art-v2 said "reimagined as crystal" and "abstract gold ornament": no
#          lettering, but a scarf became a plain gem and one image got a border.
#   art-v3 keeps the product recognisable, puts the gold on the object itself
#          and brings the magical energy back.
STYLE = (
    "Dark fantasy game item illustration of {subject}, clearly recognisable, "
    "transformed into a magical relic of glowing translucent crystal with polished gold "
    "filigree accents on the object itself. Smooth plain unmarked surfaces. "
    "One single object, large and centred, fully visible, floating in empty space. "
    "Swirling violet and cyan magical energy around it, dramatic rim lighting, "
    "soft volumetric glow, a few sparkling particles. Pure black background with nothing "
    "else in the scene. Painterly, highly detailed, rich contrast, cinematic."
)


def clean_description(raw: str | None) -> str:
    """Plain words only, at most DESCRIPTION_MAX_CHARS characters.

    Drops anything that is not a letter, space, hyphen, apostrophe or comma:
    digits (so no prices or quantities), currency signs, @ and . (so no e-mail
    or web addresses), and any markup. Whitespace is collapsed.
    """
    if not raw:
        return ""
    text = re.sub(r"[^A-Za-z\s\-',]", " ", raw)
    text = re.sub(r"\s+", " ", text).strip(" -',")
    if len(text) > DESCRIPTION_MAX_CHARS:
        text = text[:DESCRIPTION_MAX_CHARS].rsplit(" ", 1)[0].strip(" -',")
    return text


def build_prompt(category: str, description: str | None) -> str:
    label, default_subject = CATEGORIES[category]
    cleaned = clean_description(description)
    subject = f"{cleaned} ({label.lower()})" if cleaned else default_subject
    return STYLE.format(subject=subject)


# --------------------------------------------------------------------------
# Errors
# --------------------------------------------------------------------------

ErrorCode = Literal[
    "not_configured", "rate_limited", "daily_cap", "timeout", "unreachable", "rejected", "failed"
]

_STATUS: dict[str, int] = {
    "not_configured": 503,
    "rate_limited": 429,
    "daily_cap": 429,
    "timeout": 504,
    "unreachable": 502,
    "rejected": 502,
    "failed": 502,
}


class ArtworkError(Exception):
    """A safe, fixed message plus a code for the UI. Never holds secrets."""

    def __init__(self, code: ErrorCode, message: str, *, retry_after: int | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.retry_after = retry_after

    @property
    def status_code(self) -> int:
        return _STATUS[self.code]


# --------------------------------------------------------------------------
# Rate limit and daily cap
# --------------------------------------------------------------------------

class ArtworkLimiter:
    """At most ``per_minute`` calls in any 60 s and ``daily_cap`` per UTC day.

    Every attempt counts, successful or not, because a failed call can still
    use neurons.
    """

    def __init__(
        self,
        *,
        per_minute: int = PER_MINUTE,
        daily_cap: int = DAILY_CAP,
        clock: Callable[[], float] = time.monotonic,
        today: Callable[[], str] = lambda: datetime.now(UTC).date().isoformat(),
    ) -> None:
        self.per_minute = per_minute
        self.daily_cap = daily_cap
        self._clock = clock
        self._today = today
        self._recent: deque[float] = deque()
        self._day = ""
        self._used_today = 0
        self._lock = threading.Lock()

    def acquire(self) -> None:
        with self._lock:
            day = self._today()
            if day != self._day:
                self._day, self._used_today = day, 0
            if self._used_today >= self.daily_cap:
                raise ArtworkError(
                    "daily_cap",
                    "Today's artwork allowance is used up. The card keeps its emblem; try again tomorrow.",
                )
            now = self._clock()
            while self._recent and now - self._recent[0] >= 60:
                self._recent.popleft()
            if len(self._recent) >= self.per_minute:
                wait = int(60 - (now - self._recent[0])) + 1
                raise ArtworkError(
                    "rate_limited",
                    f"Too many artworks in a minute. Try again in {wait} seconds.",
                    retry_after=wait,
                )
            self._recent.append(now)
            self._used_today += 1

    @property
    def used_today(self) -> int:
        return self._used_today


# --------------------------------------------------------------------------
# Cloudflare call
# --------------------------------------------------------------------------

@dataclass(frozen=True, slots=True)
class Artwork:
    image: bytes
    media_type: str
    prompt_version: str = PROMPT_VERSION


_MAGIC = ((b"\xff\xd8\xff", "image/jpeg"), (b"\x89PNG\r\n\x1a\n", "image/png"), (b"RIFF", "image/webp"))


class ArtworkService:
    def __init__(
        self,
        limiter: ArtworkLimiter | None = None,
        *,
        transport: httpx.BaseTransport | None = None,
        environ: Callable[[str], str | None] = os.environ.get,
    ) -> None:
        self.limiter = limiter or ArtworkLimiter()
        self._transport = transport
        self._env = environ

    def _credentials(self) -> tuple[str, str]:
        account = (self._env("CLOUDFLARE_ACCOUNT_ID") or "").strip()
        token = (self._env("CLOUDFLARE_API_TOKEN") or "").strip()
        if not account or not token:
            raise ArtworkError("not_configured", "Card artwork is not set up on this server.")
        return account, token

    def generate(self, category: str, description: str | None) -> Artwork:
        account, token = self._credentials()
        self.limiter.acquire()
        prompt = build_prompt(category, description)
        url = f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/{ARTWORK_MODEL}"
        started = time.monotonic()
        try:
            with httpx.Client(timeout=REQUEST_TIMEOUT_SECONDS, transport=self._transport) as client:
                response = client.post(
                    url,
                    headers={"Authorization": f"Bearer {token}"},
                    json={"prompt": prompt, "steps": STEPS},
                )
        except httpx.TimeoutException:
            logger.warning("artwork: timed out after %.1fs", time.monotonic() - started)
            raise ArtworkError("timeout", "The artwork took too long. Try again.") from None
        except httpx.HTTPError as exc:
            logger.warning("artwork: network error (%s)", type(exc).__name__)
            raise ArtworkError("unreachable", "Could not reach the artwork service. Try again.") from None

        status = response.status_code
        logger.info("artwork: status %s in %.1fs", status, time.monotonic() - started)
        if status in (401, 403):
            raise ArtworkError("rejected", "The artwork service refused this server's credentials.")
        if status == 429:
            raise ArtworkError("rate_limited", "The artwork service is busy. Try again in a minute.", retry_after=60)
        if not 200 <= status < 300:
            raise ArtworkError("failed", f"The artwork service returned an error ({status}). Try again.")
        return Artwork(*_decode(response))


def _decode(response: httpx.Response) -> tuple[bytes, str]:
    try:
        data = response.json()
        encoded = data["result"]["image"]
        image = base64.b64decode(encoded, validate=True)
    except (ValueError, KeyError, TypeError):
        raise ArtworkError("failed", "The artwork service returned an unexpected response.") from None
    for magic, media_type in _MAGIC:
        if image.startswith(magic):
            return image, media_type
    raise ArtworkError("failed", "The artwork service returned something that is not an image.")
