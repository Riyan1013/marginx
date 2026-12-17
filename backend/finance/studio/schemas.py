"""Pydantic v2 request/response models for POST /api/v1/studio/analysis.

JSON is camelCase (like the legacy unit-economics API); Python fields are
snake_case with ``to_camel`` aliases. Requests are strict about shape:
unknown fields are rejected, numbers must be real JSON numbers (no booleans,
no numeric strings), and NaN/Infinity fail the range checks.

Monetary amounts, percentages and the exchange rate all carry explicit
bounds so the float engine can never overflow on accepted input.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator
from pydantic.alias_generators import to_camel

from . import service

__all__ = ["StudioAnalysisRequest", "StudioAnalysisResponse"]

_MAX_AMOUNT = 1e12  # matches the Money limit in finance.calc.money

Amount = Annotated[float, Field(ge=0, le=_MAX_AMOUNT)]
Price = Annotated[float, Field(ge=1e-6, le=_MAX_AMOUNT)]
Percent = Annotated[float, Field(ge=0, le=100)]
Rate = Annotated[float, Field(ge=1e-6, le=1e7)]
CurrencyCode = Annotated[str, Field(pattern=r"^[A-Z]{3}$")]


class _Model(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid"
    )


class _NumericRequestModel(_Model):
    @field_validator("*", mode="before")
    @classmethod
    def _must_be_a_json_number(cls, value: object) -> object:
        # bool is an int subclass and Pydantic would coerce "36" to 36.0:
        # accept real numbers only, like the legacy API's boolean guard.
        if value is None:
            return value
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError("must be a number")
        return value


class BaseInputs(_NumericRequestModel):
    """All seven variables of the Base scenario (all required)."""

    product_cost: Amount = Field(description="Source currency, per unit.")
    other_fixed_costs: Amount = Field(description="Source currency, per unit.")
    shipping_cost: Amount = Field(description="Target currency, per unit.")
    selling_price: Price = Field(description="Target currency, per unit.")
    platform_fee_percent: Percent = Field(description="Percent of selling price.")
    payment_fee_percent: Percent = Field(description="Percent of selling price.")
    exchange_rate: Rate = Field(
        description="Units of SOURCE currency per 1 unit of TARGET currency."
    )


class ScenarioOverrides(_NumericRequestModel):
    """Partial override of Base. A missing or null field inherits from Base."""

    product_cost: Amount | None = None
    other_fixed_costs: Amount | None = None
    shipping_cost: Amount | None = None
    selling_price: Price | None = None
    platform_fee_percent: Percent | None = None
    payment_fee_percent: Percent | None = None
    exchange_rate: Rate | None = None


class StudioAnalysisRequest(_Model):
    product_name: str | None = Field(default=None, max_length=120)
    source_currency: CurrencyCode
    target_currency: CurrencyCode
    base: BaseInputs
    best: ScenarioOverrides | None = None
    worst: ScenarioOverrides | None = None

    @field_validator("target_currency")
    @classmethod
    def _currencies_must_differ(cls, value: str, info: ValidationInfo) -> str:
        if value == info.data.get("source_currency"):
            raise ValueError("must differ from the source currency")
        return value

    def base_inputs(self) -> service.ScenarioInputs:
        return service.ScenarioInputs(**self.base.model_dump())

    def best_overrides(self) -> dict[str, float]:
        return self.best.model_dump(exclude_none=True) if self.best else {}

    def worst_overrides(self) -> dict[str, float]:
        return self.worst.model_dump(exclude_none=True) if self.worst else {}


# --------------------------------------------------------------------------
# Response
# --------------------------------------------------------------------------

class ScenarioInputsOut(_Model):
    product_cost: float
    other_fixed_costs: float
    shipping_cost: float
    selling_price: float
    platform_fee_percent: float
    payment_fee_percent: float
    exchange_rate: float


class ConvertedOut(_Model):
    """Source-currency costs converted to the target currency."""

    product_cost: float
    other_fixed_costs: float


class CostLineOut(_Model):
    key: str
    label: str
    amount: float
    share_percent: float


class BreakEvenPriceOut(_Model):
    """possible=True carries ``price``; possible=False carries ``reason``."""

    possible: bool
    price: float | None = None
    reason: str | None = None


class BreakEvenFxOut(_Model):
    """kind=rate carries ``rate`` and ``cushionPercent``; other kinds carry nothing."""

    kind: Literal["rate", "unreachable", "not_applicable"]
    rate: float | None = None
    cushion_percent: float | None = None


class BreakEvenOut(_Model):
    selling_price: BreakEvenPriceOut
    exchange_rate: BreakEvenFxOut


class ScenarioOut(_Model):
    key: Literal["best", "base", "worst"]
    inputs: ScenarioInputsOut
    changed_fields: list[str]
    converted: ConvertedOut
    revenue: float
    cost_breakdown: list[CostLineOut]
    total_costs: float
    net_profit: float
    profit_margin_percent: float
    status: Literal["PROFITABLE", "BREAK_EVEN", "LOSS"]
    break_even: BreakEvenOut

    @classmethod
    def from_result(cls, result: service.ScenarioResult) -> "ScenarioOut":
        return cls(
            key=result.key,
            inputs=ScenarioInputsOut(**result.inputs.__dict__),
            changed_fields=[to_camel(name) for name in result.changed_fields],
            converted=ConvertedOut(
                product_cost=result.converted_product_cost,
                other_fixed_costs=result.converted_other_fixed_costs,
            ),
            revenue=result.revenue,
            cost_breakdown=[CostLineOut(**line.__dict__) for line in result.cost_breakdown],
            total_costs=result.total_costs,
            net_profit=result.net_profit,
            profit_margin_percent=result.profit_margin_percent,
            status=result.status,
            break_even=BreakEvenOut(
                selling_price=BreakEvenPriceOut(**result.break_even_price.__dict__),
                exchange_rate=BreakEvenFxOut(**result.break_even_fx.__dict__),
            ),
        )


class ScenariosOut(_Model):
    best: ScenarioOut
    base: ScenarioOut
    worst: ScenarioOut


class MarginRangeOut(_Model):
    min: float
    max: float


class SummaryOut(_Model):
    profitable_count: int
    worst_case_status: Literal["PROFITABLE", "BREAK_EVEN", "LOSS"]
    margin_range_percent: MarginRangeOut


class StudioAnalysisResponse(_Model):
    product_name: str | None = None
    source_currency: str
    target_currency: str
    scenarios: ScenariosOut
    summary: SummaryOut

    @classmethod
    def from_analysis(
        cls, request: StudioAnalysisRequest, analysis: service.StudioAnalysis
    ) -> "StudioAnalysisResponse":
        summary = analysis.summary
        return cls(
            product_name=request.product_name,
            source_currency=request.source_currency,
            target_currency=request.target_currency,
            scenarios=ScenariosOut(
                **{
                    key: ScenarioOut.from_result(result)
                    for key, result in analysis.scenarios.items()
                }
            ),
            summary=SummaryOut(
                profitable_count=summary.profitable_count,
                worst_case_status=summary.worst_case_status,
                margin_range_percent=MarginRangeOut(
                    min=summary.margin_min_percent, max=summary.margin_max_percent
                ),
            ),
        )
