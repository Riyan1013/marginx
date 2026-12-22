"""Request and response models for Market Legends (camelCase JSON, like Studio).

The request carries product INPUTS only. ``extra="forbid"`` means a browser that
sends a score, tier or margin gets a 422: the server always calculates the
results itself.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationInfo, field_validator
from pydantic.alias_generators import to_camel

from ..studio import service as studio_service
from ..studio.currencies import ExchangeRateQuote
from ..studio.schemas import BaseInputs, CurrencyCode
from .adapter import ForgeInput, Forged, InputSource
from .artwork import Category
from .reasons import PART_LABELS, limit_message, part_message, stress_message, tier_reasons
from .rules import LimitKey, TierKey

__all__ = ["ArtworkRequest", "ForgeRequest", "ForgeResponse", "to_response"]

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class _Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


class ForgeRequest(_Model):
    product_name: Annotated[Text, Field(max_length=120)]
    destination: Annotated[Text, Field(max_length=60)] = Field(
        description="Destination market shown on the card, e.g. 'United Kingdom'."
    )
    source_currency: CurrencyCode = Field(description="Cost currency.")
    target_currency: CurrencyCode = Field(description="Selling currency.")
    exchange_rate_quote: ExchangeRateQuote = studio_service.DEFAULT_QUOTE
    inputs: BaseInputs
    figures_confirmed: bool = Field(
        default=False,
        description="'I confirm these figures are real'. Unticked counts as estimated.",
    )
    input_source: InputSource = Field(
        default="entered", description="'demo' always counts as estimated."
    )

    @field_validator("figures_confirmed", mode="before")
    @classmethod
    def _must_be_a_json_bool(cls, value: object) -> object:
        if not isinstance(value, bool):
            raise ValueError("must be true or false")
        return value

    @field_validator("inputs")
    @classmethod
    def _rate_is_one_for_same_currency(cls, value: BaseInputs, info: ValidationInfo) -> BaseInputs:
        source, target = info.data.get("source_currency"), info.data.get("target_currency")
        if source is not None and source == target and value.exchange_rate != 1:
            raise ValueError("exchangeRate must be 1 when both currencies are the same")
        return value

    def to_forge_input(self) -> ForgeInput:
        return ForgeInput(
            product_name=self.product_name,
            destination=self.destination,
            source_currency=self.source_currency,
            target_currency=self.target_currency,
            quote=self.exchange_rate_quote,
            inputs=studio_service.ScenarioInputs(**self.inputs.model_dump()),
            figures_confirmed=self.figures_confirmed,
            input_source=self.input_source,
        )


class ArtworkRequest(_Model):
    """Everything the artwork service may see: a category and a short description.

    No price, cost, margin or customer field exists, and extra fields are
    rejected. The description is cleaned again before it is sent (see
    finance.legends.artwork.clean_description).
    """

    category: Category
    description: Annotated[str, Field(max_length=120)] | None = None


# --------------------------------------------------------------------------
# Response
# --------------------------------------------------------------------------

class EngineRunOut(_Model):
    """One engine run (base or stressed), in the selling currency per unit."""

    shipping_cost: float
    exchange_rate: float
    revenue: float
    total_costs: float
    net_profit: float
    profit_margin_percent: float
    status: studio_service.Status


class ScorePartOut(_Model):
    key: Literal["stressed_margin", "base_margin", "freight_share"]
    label: str
    value_percent: float
    points: float
    max_points: float
    message: str


class LimitOut(_Model):
    key: LimitKey
    cap_tier: TierKey
    cap_label: str
    lowered: bool
    message: str


class StressOut(_Model):
    freight_increase_percent: float
    currency_shock_applied: bool
    selling_currency_weaken_percent: float
    message: str
    result: EngineRunOut


class CardOut(_Model):
    """Exactly what the card face shows."""

    product_name: str
    destination: str
    tier: TierKey
    tier_label: str
    score: float
    unit_margin_percent: float
    stressed_margin_percent: float
    freight_share_percent: float


class ForgeResponse(_Model):
    rules_version: str
    card: CardOut
    score_tier: TierKey
    score_tier_label: str
    raw_score: float
    estimated: bool
    figures_confirmed: bool
    input_source: InputSource
    source_currency: str
    target_currency: str
    exchange_rate_quote: ExchangeRateQuote
    inputs: BaseInputs
    base: EngineRunOut
    stress: StressOut
    score_parts: list[ScorePartOut]
    limits: list[LimitOut]
    tier_reasons: list[str]


def _run(result: studio_service.ScenarioResult) -> EngineRunOut:
    return EngineRunOut(
        shipping_cost=result.inputs.shipping_cost,
        exchange_rate=result.inputs.exchange_rate,
        revenue=result.revenue,
        total_costs=result.total_costs,
        net_profit=result.net_profit,
        profit_margin_percent=result.profit_margin_percent,
        status=result.status,
    )


def to_response(request: ForgeRequest, forged: Forged) -> ForgeResponse:
    rules, g, req = forged.rules, forged.grade, forged.request
    return ForgeResponse(
        rules_version=rules.version,
        card=CardOut(
            product_name=req.product_name,
            destination=req.destination,
            tier=g.tier,
            tier_label=rules.label(g.tier),
            score=g.score,
            unit_margin_percent=forged.base.profit_margin_percent,
            stressed_margin_percent=forged.stressed.profit_margin_percent,
            freight_share_percent=forged.freight_share_percent,
        ),
        score_tier=g.score_tier,
        score_tier_label=rules.label(g.score_tier),
        raw_score=g.raw_score,
        estimated=req.estimated,
        figures_confirmed=req.figures_confirmed,
        input_source=req.input_source,
        source_currency=req.source_currency,
        target_currency=req.target_currency,
        exchange_rate_quote=req.quote,
        inputs=request.inputs,
        base=_run(forged.base),
        stress=StressOut(
            freight_increase_percent=forged.stress.freight_increase_percent,
            currency_shock_applied=forged.stress.currency_shock_applied,
            selling_currency_weaken_percent=forged.stress.selling_currency_weaken_percent,
            message=stress_message(forged),
            result=_run(forged.stressed),
        ),
        score_parts=[
            ScorePartOut(
                key=part.key,
                label=PART_LABELS[part.key],
                value_percent=part.value_percent,
                points=part.points,
                max_points=part.max_points,
                message=part_message(part, rules),
            )
            for part in g.parts
        ],
        limits=[
            LimitOut(
                key=hit.key,
                cap_tier=hit.cap,
                cap_label=rules.label(hit.cap),
                lowered=hit.lowered,
                message=limit_message(hit, forged),
            )
            for hit in g.limits
        ],
        tier_reasons=tier_reasons(forged),
    )
