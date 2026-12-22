"""Market Legends rarity rules (v1): config, score parts, tier boundaries, limits.

Pure-function tests: no engine involved. Expected values are the plain
arithmetic of the approved rules, written out by hand.
"""

import json

import pytest
from pydantic import ValidationError

from finance.legends.rules import (
    RULES_FILE,
    Measures,
    Rules,
    apply_limits,
    grade,
    load_rules,
    round_score,
    tier_for_score,
)

RULES = load_rules()


def measures(base=20.0, stressed=10.0, freight=20.0, base_loss=False, stressed_loss=False):
    return Measures(
        base_margin_percent=base,
        stressed_margin_percent=stressed,
        freight_share_percent=freight,
        base_loss=base_loss,
        stressed_loss=stressed_loss,
    )


# --------------------------------------------------------------- config (v1)

def test_rules_file_holds_the_approved_v1_values():
    # Pinned so a rule change has to be a deliberate new version, never a quiet edit.
    assert RULES.version == "v1"
    assert RULES.stress.freight_increase_percent == 50
    assert RULES.stress.selling_currency_weaken_percent == 5
    s = RULES.score
    assert (s.stressed_margin.points, s.stressed_margin.zero_at_percent, s.stressed_margin.full_at_percent) == (43.75, 0, 15)
    assert (s.base_margin.points, s.base_margin.zero_at_percent, s.base_margin.full_at_percent) == (37.5, 0, 25)
    assert (s.freight_share.points, s.freight_share.zero_at_percent, s.freight_share.full_at_percent) == (18.75, 35, 10)
    assert [(b.key, b.label, b.min_score) for b in RULES.tiers] == [
        ("common", "Common", 0),
        ("uncommon", "Uncommon", 35),
        ("rare", "Rare", 55),
        ("epic", "Epic", 70),
        ("legendary", "Legendary", 85),
    ]
    assert RULES.unstable_label == "Unstable"
    assert RULES.limits.stress_loss_max_tier == "uncommon"
    assert RULES.limits.estimated_max_tier == "rare"
    assert RULES.limits.legendary_min_stressed_margin_percent == 8


def _raw_config():
    return json.loads(RULES_FILE.read_text(encoding="utf-8"))


def test_config_rejects_points_that_do_not_add_up_to_100():
    raw = _raw_config()
    raw["score"]["base_margin"]["points"] = 40
    with pytest.raises(ValidationError, match="add up to 100"):
        Rules.model_validate(raw)


def test_config_rejects_tiers_out_of_order():
    raw = _raw_config()
    raw["tiers"][2]["min_score"] = 30  # rare below uncommon
    with pytest.raises(ValidationError, match="strictly increase"):
        Rules.model_validate(raw)


def test_config_rejects_unknown_fields():
    raw = _raw_config()
    raw["limits"]["break_even_buffer"] = 10  # dropped in the approved rules
    with pytest.raises(ValidationError):
        Rules.model_validate(raw)


# --------------------------------------------------------------- score parts

@pytest.mark.parametrize(
    ("value", "points"),
    [(-5, 0), (0, 0), (7.5, 43.75 / 2), (15, 43.75), (40, 43.75)],
)
def test_stressed_margin_points(value, points):
    assert RULES.score.stressed_margin.points_for(value) == pytest.approx(points)


@pytest.mark.parametrize(
    ("value", "points"),
    [(-3, 0), (0, 0), (10, 37.5 * 10 / 25), (25, 37.5), (60, 37.5)],
)
def test_base_margin_points(value, points):
    assert RULES.score.base_margin.points_for(value) == pytest.approx(points)


@pytest.mark.parametrize(
    ("value", "points"),
    [(0, 18.75), (10, 18.75), (22.5, 18.75 / 2), (35, 0), (80, 0)],
)
def test_freight_share_points_fall_as_freight_rises(value, points):
    assert RULES.score.freight_share.points_for(value) == pytest.approx(points)


def test_perfect_measures_score_100():
    g = grade(measures(base=25, stressed=15, freight=10), estimated=False)
    assert g.score == 100.0
    assert g.tier == "legendary"


# --------------------------------------------------------------- tiers

@pytest.mark.parametrize(
    ("score", "tier"),
    [
        (0.0, "common"),
        (34.9, "common"),
        (35.0, "uncommon"),
        (54.9, "uncommon"),
        (55.0, "rare"),
        (69.9, "rare"),
        (70.0, "epic"),
        (84.9, "epic"),
        (85.0, "legendary"),
        (100.0, "legendary"),
    ],
)
def test_tier_boundaries(score, tier):
    assert tier_for_score(score, RULES) == tier


@pytest.mark.parametrize(
    ("raw", "rounded"),
    [(84.95, 85.0), (84.9499, 84.9), (34.95, 35.0), (41.7155, 41.7), (74.8, 74.8)],
)
def test_score_rounds_half_up_to_one_decimal(raw, rounded):
    assert round_score(raw) == rounded


def test_tier_is_set_from_the_rounded_score():
    # 43.75*s/15 + 37.5 + 18.75 = 84.95 exactly when s = 15 * 28.7 / 43.75
    s = 15 * 28.7 / 43.75
    g = grade(measures(base=25, stressed=s, freight=10), estimated=False)
    assert g.raw_score == pytest.approx(84.95)
    assert g.score == 85.0
    assert g.score_tier == "legendary"


# --------------------------------------------------------------- limits

def test_base_loss_makes_the_card_unstable():
    tier, hits = apply_limits("rare", measures(base_loss=True, stressed_loss=True), estimated=False, rules=RULES)
    assert tier == "unstable"
    assert [(h.key, h.cap, h.lowered) for h in hits] == [
        ("base_loss", "unstable", True),
        ("stress_loss", "uncommon", False),
    ]


@pytest.mark.parametrize("score_tier", ["rare", "epic", "legendary"])
def test_stress_loss_caps_at_uncommon(score_tier):
    # Tested directly: realistic inputs that lose money under stress already
    # score below Rare, because the margin-after-stress part is then zero.
    tier, hits = apply_limits(score_tier, measures(stressed=-0.5, stressed_loss=True), estimated=False, rules=RULES)
    assert tier == "uncommon"
    assert (hits[0].key, hits[0].cap, hits[0].lowered) == ("stress_loss", "uncommon", True)
    # From Legendary the 8% floor also holds, but the stress cap already went lower.
    assert [h.key for h in hits[1:]] == (["legendary_stress_floor"] if score_tier == "legendary" else [])


@pytest.mark.parametrize("score_tier", ["common", "uncommon"])
def test_stress_loss_is_still_reported_when_the_score_is_already_low(score_tier):
    tier, hits = apply_limits(score_tier, measures(stressed=-0.5, stressed_loss=True), estimated=False, rules=RULES)
    assert tier == score_tier
    assert [(h.key, h.lowered) for h in hits] == [("stress_loss", False)]


def test_stress_loss_cap_on_synthetic_high_score():
    # Score from measures alone: 0 + 37.5 + 18.75 = 56.25 -> Rare; the cap gives Uncommon.
    g = grade(measures(base=25, stressed=-0.1, freight=10, stressed_loss=True), estimated=False)
    assert g.score == 56.3
    assert g.score_tier == "rare"
    assert g.tier == "uncommon"


@pytest.mark.parametrize(("score_tier", "expected"), [("legendary", "rare"), ("epic", "rare"), ("rare", "rare"), ("common", "common")])
def test_estimated_inputs_allow_rare_at_most(score_tier, expected):
    tier, hits = apply_limits(score_tier, measures(), estimated=True, rules=RULES)
    assert tier == expected
    assert [(h.key, h.cap) for h in hits] == [("estimated", "rare")]
    assert hits[0].lowered is (score_tier in ("legendary", "epic"))


def test_legendary_needs_8_percent_after_stress():
    # Like the stress-loss cap, tested directly: under v1 weights a score of 85
    # already needs about 9.86% after stress, so this floor cannot bind today.
    tier, hits = apply_limits("legendary", measures(stressed=7.99), estimated=False, rules=RULES)
    assert tier == "epic"
    assert [(h.key, h.cap, h.lowered) for h in hits] == [("legendary_stress_floor", "epic", True)]


def test_legendary_at_exactly_8_percent_after_stress_stays_legendary():
    tier, hits = apply_limits("legendary", measures(stressed=8.0), estimated=False, rules=RULES)
    assert tier == "legendary"
    assert hits == ()


def test_legendary_floor_is_not_reported_below_legendary():
    tier, hits = apply_limits("epic", measures(stressed=5.0), estimated=False, rules=RULES)
    assert tier == "epic"
    assert hits == ()


def test_limits_combine_to_the_lowest_cap():
    tier, hits = apply_limits("legendary", measures(stressed=-1, stressed_loss=True), estimated=True, rules=RULES)
    assert tier == "uncommon"
    assert [(h.key, h.lowered) for h in hits] == [
        ("stress_loss", True),
        ("estimated", False),
        ("legendary_stress_floor", False),
    ]
