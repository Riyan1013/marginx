"""Market Legends rarity rules: pure, framework-free, deterministic.

Turns three measures that the engine adapter takes from engine results into a
score out of 100 and a tier. Nothing here calculates money: the margins and the
freight share come from ``finance.studio`` (which calls the protected engine).

The numbers live in a versioned file (``rules_v1.json``) so a rule change is a
new version, never a silent edit. Approved rules (v1):

Score: three linear measures, each clamped between "no points" and "full points"
  * margin after stress   43.75 points, 0% -> none, 15% or more -> full
  * unit margin (base)    37.5  points, 0% -> none, 25% or more -> full
  * freight share of price 18.75 points, 35% or more -> none, 10% or less -> full
The total is rounded to one decimal (half up) and the tier comes from that value:
  Common < 35 <= Uncommon < 55 <= Rare < 70 <= Epic < 85 <= Legendary.

Limits, applied after the score:
  * a loss per unit before stress makes the card Unstable;
  * a loss after stress allows Uncommon at most;
  * any estimated input allows Rare at most;
  * Legendary also needs at least 8% margin after stress (else Epic at most).
"Loss" is Studio's status (net profit below zero beyond float noise).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

__all__ = [
    "Grade",
    "LimitKey",
    "LimitHit",
    "Measures",
    "Rules",
    "ScorePart",
    "TierKey",
    "apply_limits",
    "grade",
    "load_rules",
    "round_score",
    "score_measures",
    "tier_for_score",
]

TierKey = Literal["unstable", "common", "uncommon", "rare", "epic", "legendary"]
ScoredTier = Literal["common", "uncommon", "rare", "epic", "legendary"]
LimitKey = Literal["base_loss", "stress_loss", "estimated", "legendary_stress_floor"]

# Lowest to highest. Unstable sits below the score ladder: only a base loss gives it.
TIER_ORDER: tuple[TierKey, ...] = ("unstable", "common", "uncommon", "rare", "epic", "legendary")

RULES_FILE = Path(__file__).with_name("rules_v1.json")


# --------------------------------------------------------------------------
# Versioned config
# --------------------------------------------------------------------------

class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class StressRules(_Strict):
    freight_increase_percent: float = Field(ge=0)
    selling_currency_weaken_percent: float = Field(ge=0, lt=100)


class Measure(_Strict):
    points: float = Field(gt=0)
    zero_at_percent: float
    full_at_percent: float

    @model_validator(mode="after")
    def _distinct_ends(self) -> Measure:
        if self.zero_at_percent == self.full_at_percent:
            raise ValueError("zero_at_percent and full_at_percent must differ")
        return self

    def points_for(self, value_percent: float) -> float:
        """Linear between the two ends, clamped to [0, points]."""
        fraction = (value_percent - self.zero_at_percent) / (
            self.full_at_percent - self.zero_at_percent
        )
        return self.points * min(1.0, max(0.0, fraction))


class ScoreRules(_Strict):
    stressed_margin: Measure
    base_margin: Measure
    freight_share: Measure


class TierBand(_Strict):
    key: ScoredTier
    label: str
    min_score: float


class LimitRules(_Strict):
    stress_loss_max_tier: ScoredTier
    estimated_max_tier: ScoredTier
    legendary_min_stressed_margin_percent: float


class Rules(_Strict):
    version: str
    stress: StressRules
    score: ScoreRules
    tiers: tuple[TierBand, ...]
    unstable_label: str
    limits: LimitRules

    @model_validator(mode="after")
    def _consistent(self) -> Rules:
        total = (
            self.score.stressed_margin.points
            + self.score.base_margin.points
            + self.score.freight_share.points
        )
        if abs(total - 100) > 1e-9:
            raise ValueError(f"score points must add up to 100 (got {total})")
        keys = [band.key for band in self.tiers]
        if keys != ["common", "uncommon", "rare", "epic", "legendary"]:
            raise ValueError("tiers must be common, uncommon, rare, epic, legendary in order")
        mins = [band.min_score for band in self.tiers]
        if mins[0] != 0 or any(a >= b for a, b in zip(mins, mins[1:])):
            raise ValueError("tier min_score must start at 0 and strictly increase")
        return self

    def label(self, tier: TierKey) -> str:
        if tier == "unstable":
            return self.unstable_label
        return next(band.label for band in self.tiers if band.key == tier)

    def band(self, tier: ScoredTier) -> tuple[float, float | None]:
        """(min_score, next tier's min_score or None) for a scored tier."""
        for index, band in enumerate(self.tiers):
            if band.key == tier:
                upper = self.tiers[index + 1].min_score if index + 1 < len(self.tiers) else None
                return band.min_score, upper
        raise KeyError(tier)


@lru_cache(maxsize=1)
def load_rules() -> Rules:
    """The current rules (v1), validated once and cached."""
    return Rules.model_validate(json.loads(RULES_FILE.read_text(encoding="utf-8")))


# --------------------------------------------------------------------------
# Grading
# --------------------------------------------------------------------------

@dataclass(frozen=True, slots=True)
class Measures:
    """What the score reads. Every value comes from engine results."""

    base_margin_percent: float
    stressed_margin_percent: float
    freight_share_percent: float
    base_loss: bool
    stressed_loss: bool


@dataclass(frozen=True, slots=True)
class ScorePart:
    key: Literal["stressed_margin", "base_margin", "freight_share"]
    value_percent: float
    points: float
    max_points: float


@dataclass(frozen=True, slots=True)
class LimitHit:
    key: LimitKey
    cap: TierKey
    lowered: bool  # True when this limit changed the tier the score alone gave


@dataclass(frozen=True, slots=True)
class Grade:
    raw_score: float
    score: float
    score_tier: ScoredTier
    tier: TierKey
    parts: tuple[ScorePart, ...]
    limits: tuple[LimitHit, ...]


def round_score(raw: float) -> float:
    """One decimal, half up (2 d.p. -> 1 d.p. exactly as a person would)."""
    return float(Decimal(repr(raw)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def score_measures(measures: Measures, rules: Rules) -> tuple[ScorePart, ...]:
    score = rules.score
    return (
        ScorePart(
            "stressed_margin",
            measures.stressed_margin_percent,
            score.stressed_margin.points_for(measures.stressed_margin_percent),
            score.stressed_margin.points,
        ),
        ScorePart(
            "base_margin",
            measures.base_margin_percent,
            score.base_margin.points_for(measures.base_margin_percent),
            score.base_margin.points,
        ),
        ScorePart(
            "freight_share",
            measures.freight_share_percent,
            score.freight_share.points_for(measures.freight_share_percent),
            score.freight_share.points,
        ),
    )


def tier_for_score(score: float, rules: Rules) -> ScoredTier:
    """Tier band for an already rounded score."""
    tier: ScoredTier = rules.tiers[0].key
    for band in rules.tiers:
        if score >= band.min_score:
            tier = band.key
    return tier


def _rank(tier: TierKey) -> int:
    return TIER_ORDER.index(tier)


def apply_limits(
    score_tier: ScoredTier, measures: Measures, *, estimated: bool, rules: Rules
) -> tuple[TierKey, tuple[LimitHit, ...]]:
    """Apply the limits to the tier the score gave. Returns (final tier, limits hit).

    Every limit whose condition holds is listed, even when the score already
    kept the tier below its cap (``lowered`` is then False), so the card can
    always explain it. The Legendary floor is listed only when the score
    reached Legendary: below that it says nothing useful.
    """
    limits = rules.limits
    hits: list[LimitHit] = []
    tier: TierKey = score_tier

    def cap(key: LimitKey, ceiling: TierKey) -> None:
        nonlocal tier
        lowered = _rank(ceiling) < _rank(tier)
        if lowered:
            tier = ceiling
        hits.append(LimitHit(key, ceiling, lowered))

    if measures.base_loss:
        hits.append(LimitHit("base_loss", "unstable", True))
        tier = "unstable"
    if measures.stressed_loss:
        cap("stress_loss", limits.stress_loss_max_tier)
    if estimated:
        cap("estimated", limits.estimated_max_tier)
    if (
        score_tier == "legendary"
        and measures.stressed_margin_percent < limits.legendary_min_stressed_margin_percent
    ):
        cap("legendary_stress_floor", "epic")
    return tier, tuple(hits)


def grade(measures: Measures, *, estimated: bool, rules: Rules | None = None) -> Grade:
    rules = rules or load_rules()
    parts = score_measures(measures, rules)
    raw = sum(part.points for part in parts)
    score = round_score(raw)
    score_tier = tier_for_score(score, rules)
    tier, limits = apply_limits(score_tier, measures, estimated=estimated, rules=rules)
    return Grade(raw, score, score_tier, tier, parts, limits)
