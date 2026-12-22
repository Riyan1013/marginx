"""Plain-language reasons for a card's tier.

Only restates figures that are already on the forged result (engine margins,
the freight share of price, the score and the rules). It adds no numbers.
"""

from __future__ import annotations

from .adapter import Forged
from .rules import LimitHit, Rules, ScorePart, TierKey

__all__ = ["PART_LABELS", "limit_message", "part_message", "stress_message", "tier_reasons"]

PART_LABELS = {
    "stressed_margin": "Margin after stress",
    "base_margin": "Unit margin",
    "freight_share": "Freight share of price",
}


def _pct(value: float) -> str:
    text = f"{value:.1f}"
    return "0.0%" if text == "-0.0" else f"{text}%"


def _pts(value: float) -> str:
    return f"{value:.2f}".rstrip("0").rstrip(".")


def _band_text(rules: Rules, tier: TierKey) -> str:
    if tier == "unstable":
        return ""
    low, high = rules.band(tier)
    if low == 0 and high is not None:
        return f"under {_pts(high)}"
    if high is None:
        return f"{_pts(low)} and above"
    return f"{_pts(low)} to under {_pts(high)}"


def part_message(part: ScorePart, rules: Rules) -> str:
    measure = getattr(rules.score, part.key)
    earned = f"{_pts(part.points)} of {_pts(part.max_points)} points"
    if part.key == "freight_share":
        return (
            f"Freight is {_pct(part.value_percent)} of the selling price: {earned} "
            f"(full points at {_pts(measure.full_at_percent)}% or less, "
            f"none at {_pts(measure.zero_at_percent)}% or more)."
        )
    label = PART_LABELS[part.key]
    return (
        f"{label} is {_pct(part.value_percent)}: {earned} "
        f"(full points at {_pts(measure.full_at_percent)}% or more)."
    )


def stress_message(forged: Forged) -> str:
    stress = forged.stress
    request = forged.request
    freight = f"freight up {_pts(stress.freight_increase_percent)}%"
    if stress.currency_shock_applied:
        return (
            f"Stress test: {freight} and {request.target_currency} "
            f"{_pts(stress.selling_currency_weaken_percent)}% weaker against "
            f"{request.source_currency}. Margin after stress: "
            f"{_pct(forged.stressed.profit_margin_percent)}."
        )
    return (
        f"Stress test: {freight}. Both prices are in {request.source_currency}, so the "
        f"currency shock was skipped. Margin after stress: "
        f"{_pct(forged.stressed.profit_margin_percent)}."
    )


def limit_message(hit: LimitHit, forged: Forged) -> str:
    rules = forged.rules
    cap = rules.label(hit.cap)
    score_tier = rules.label(forged.grade.score_tier)
    if hit.key == "base_loss":
        return "It loses money on each unit before any stress, so the card is Unstable."
    if hit.key == "stress_loss":
        cause = "It makes a loss under stress"
    elif hit.key == "estimated":
        cause = (
            "Demo figures always count as estimated"
            if forged.request.input_source == "demo"
            else "The figures are not confirmed as real"
        )
    else:  # legendary_stress_floor
        floor = _pts(rules.limits.legendary_min_stressed_margin_percent)
        return (
            f"Legendary also needs at least {floor}% margin after stress; this has "
            f"{_pct(forged.stressed.profit_margin_percent)}, so the card is {cap}."
        )
    if hit.lowered:
        return f"{cause}, so the card is capped at {cap} (the score alone gave {score_tier})."
    return f"{cause}, so the card can be {cap} at most."


def tier_reasons(forged: Forged) -> list[str]:
    """Ordered explanation for a "Why this tier?" panel."""
    rules = forged.rules
    g = forged.grade
    band = _band_text(rules, g.score_tier)
    reasons = [
        f"Score {g.score:.1f} out of 100 is in the {rules.label(g.score_tier)} band ({band})."
    ]
    reasons += [part_message(part, rules) for part in g.parts]
    reasons.append(stress_message(forged))
    reasons += [limit_message(hit, forged) for hit in g.limits]
    return reasons
