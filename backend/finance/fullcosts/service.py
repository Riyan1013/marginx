"""Full costs: request -> cost model 2.0, next to today's engine.

No cost rule is written here. The profit after full costs and every cost line come from
the evaluator (``finance.calc.costmodel``); the quick estimate comes from the
protected engine. This module chooses which inputs each one gets, and lists
the differences as steps.

THE QUICK ESTIMATE
------------------
Today's Studio knows seven inputs. They are fed from the same request, exactly
as docs/COST-MODEL.md section 13.2 maps them:

    product cost              product cost
    other fixed costs         other costs + packaging ("packaging, handling")
    shipping cost             freight (India) or fulfilment (UK)
    selling price             the price as typed (UK: including VAT)
    platform / payment fee    the two percentage fees, on that price
    exchange rate             the typed rate

Everything else is a cost the quick estimate does not know, and becomes a step.

THE STEPS
---------
``quick estimate + every step = profit after full costs`` holds on the unrounded values,
and is checked on every run (``ReconciliationError``). Each displayed step is
rounded to the cent; when the rounded steps do not add up to the rounded real
profit, a "Rounding" step carries the missing cent, so what is shown always
adds up too.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, localcontext

from pydantic.alias_generators import to_camel

from ..calc.costlines.vocab import Payer
from ..calc.costmodel import (
    Amount,
    CostCurrency,
    CostModelInputError,
    CostModelInputs,
    CostModelResult,
    ExchangeRate,
    FeeBase,
    Lane,
    Quote,
    Returns,
    TaxAccountedBy,
    evaluate,
)
from ..calc.costmodel.inputs import to_selling
from ..calc.money import make_context, round_amount
from ..engine import BreakEvenPrice, UnitEconomicsResult, calculate_unit_economics
from .schemas import FullCostsRequest, SellingMethod

ZERO = Decimal(0)
HUNDRED = Decimal(100)
CENT_PLACES = 2


@dataclass(frozen=True)
class FieldProblem:
    field: str  # request field, camelCase; "" for the whole request
    message: str


class FullCostsInputError(ValueError):
    def __init__(self, problems: list[FieldProblem]):
        self.problems = problems
        super().__init__("; ".join(f"{p.field}: {p.message}" for p in problems))


class ReconciliationError(RuntimeError):
    """The steps do not lead from the quick estimate to the profit after full costs. A bug:
    the run fails instead of showing figures that do not add up."""


# ------------------------------------------------------------ which fields apply
_ALWAYS = {"selling_method", "price", "product_cost", "marketplace_fee_percent",
           "payment_fee_percent", "return_rate_percent"}
_MORE_COMMON = {"other_costs", "other_costs_currency", "packaging", "packaging_currency",
                "marketplace_fee_per_order", "payment_fee_per_order", "units_per_order",
                "advertising_per_unit", "advertising_percent",
                "refund_percent", "fee_refund_percent", "return_shipping", "recovered_value"}
_RATE = {"exchange_rate", "exchange_rate_quote", "rate_includes_margin", "rate_entered_on", "fx_fee_percent"}
_INDIA = {"freight", "freight_currency", "fulfilment", "customs_value", "duty_rate_percent",
          "insurance", "insurance_percent", "brokerage_per_shipment", "units_per_shipment"} | _RATE
_UK = {"vat_rate_percent", "fulfilment", "fee_base", "home_currency"}

NOT_USED = "Not used for this way of selling"


def converts_payout(request: FullCostsRequest) -> bool:
    return request.selling_method.is_india or request.home_currency not in (None, "GBP")


def _allowed(request: FullCostsRequest) -> set[str]:
    allowed = _ALWAYS | _MORE_COMMON | (_INDIA if request.selling_method.is_india else _UK)
    return allowed | _RATE if converts_payout(request) else allowed


def _required(request: FullCostsRequest) -> set[str]:
    """Main-form fields that must be typed (0 is an answer; blank is not)."""
    required = {"freight"} if request.selling_method.is_india else {"vat_rate_percent", "fulfilment"}
    if request.selling_method is SellingMethod.IN_US_DDP:
        required |= {"customs_value", "duty_rate_percent"}
    if converts_payout(request):
        required.add("exchange_rate")
        if not request.rate_includes_margin:
            required.add("fx_fee_percent")
    return required


#: Evaluator field -> request field, for its error messages.
_EVALUATOR_FIELDS = {
    "price_tax_rate": "vat_rate_percent",
    "marketplace_fee_rate": "marketplace_fee_percent",
    "payment_fee_rate": "payment_fee_percent",
    "order_fee": "marketplace_fee_per_order",
    "payment_order_fee": "payment_fee_per_order",
    "insurance_rate": "insurance_percent",
    "brokerage": "brokerage_per_shipment",
    "duty_rate": "duty_rate_percent",
    "advertising": "advertising_per_unit",
    "advertising_rate": "advertising_percent",
    "fx": "exchange_rate",
    "fx.rate": "exchange_rate",
    "fx.entered_on": "rate_entered_on",
    "fx_fee_rate": "fx_fee_percent",
    "returns.rate": "return_rate_percent",
    "returns.refund_share": "refund_percent",
    "returns.fee_refund_share": "fee_refund_percent",
    "returns.return_shipping": "return_shipping",
    "returns.recovered_value": "recovered_value",
}

_FRIENDLY = {
    ("customs_value", "a typed customs value is needed for duty or insurance on it"):
        "Needed to work out duty or insurance on it",
    ("returns.recovered_value", "must not exceed the converted product cost"):
        "Cannot be more than the product cost",
    ("fx.entered_on", "a rate cannot be entered after the run date"): "Cannot be in the future",
    ("price", "must be greater than zero"): "Must be greater than 0",
}


def _translate(error: CostModelInputError) -> FullCostsInputError:
    problems = []
    for problem in error.problems:
        name = _EVALUATOR_FIELDS.get(problem.field) or _EVALUATOR_FIELDS.get(
            problem.field.split(".")[0], problem.field.split(".")[0])
        message = _FRIENDLY.get((problem.field, problem.message), problem.message)
        problems.append(FieldProblem(to_camel(name), message[:1].upper() + message[1:]))
    return FullCostsInputError(problems)


# ------------------------------------------------------------ request -> inputs
def to_inputs(request: FullCostsRequest) -> CostModelInputs:
    """The evaluator's inputs. Refuses every field the selling method does not use."""
    allowed, required = _allowed(request), _required(request)
    problems = [
        FieldProblem(to_camel(name), NOT_USED)
        for name in FullCostsRequest.model_fields
        if name not in allowed and getattr(request, name) is not None
    ]
    problems += [
        FieldProblem(to_camel(name), "Required")
        for name in FullCostsRequest.model_fields
        if name in required and getattr(request, name) is None
    ]
    if request.rate_includes_margin and request.fx_fee_percent:
        problems.append(FieldProblem(
            "fxFeePercent", "The rate already includes the provider's margin; an FX fee would count it twice"))
    selling, home_code = ("USD", "INR") if request.selling_method.is_india else ("GBP", None)
    for name in ("freight_currency", "other_costs_currency", "packaging_currency"):
        code = getattr(request, name)
        if name in allowed and code is not None and code not in (selling, home_code):
            problems.append(FieldProblem(to_camel(name), f"Use {selling}" + (f" or {home_code}" if home_code else "")))
    if problems:
        raise FullCostsInputError(problems)

    def amount(value: Decimal | None, code: str | None = None, units: int | None = None) -> Amount:
        currency = CostCurrency.HOME if code is not None and code != selling else CostCurrency.SELLING
        return Amount(value if value is not None else ZERO, currency, units or 1)

    def share(percent: Decimal | None, default: Decimal = ZERO) -> Decimal:
        # Exact: at most 6 decimals typed, so at most 8 as a fraction.
        return default if percent is None else percent.scaleb(-2)

    fx = None
    if request.exchange_rate is not None:
        fx = ExchangeRate(
            rate=request.exchange_rate,
            quote=request.exchange_rate_quote or Quote.SOURCE_PER_TARGET,
            includes_provider_margin=bool(request.rate_includes_margin),
            entered_on=request.rate_entered_on,
        )
    one = Decimal(1)
    with localcontext(make_context()):
        return CostModelInputs(
            lane=Lane.IN_US if request.selling_method.is_india else Lane.GB_GB,
            price=request.price,
            product_cost=amount(request.product_cost, home_code),
            home_currency=request.home_currency,
            price_tax_rate=share(request.vat_rate_percent),
            tax_accounted_by=(
                TaxAccountedBy.MARKETPLACE
                if request.selling_method is SellingMethod.GB_GB_MARKETPLACE_VAT
                else TaxAccountedBy.SELLER
            ),
            fee_base=request.fee_base or FeeBase.PRICE_WITH_TAX,
            marketplace_fee_rate=share(request.marketplace_fee_percent),
            payment_fee_rate=share(request.payment_fee_percent),
            order_fee=amount(request.marketplace_fee_per_order, units=request.units_per_order),
            payment_order_fee=amount(request.payment_fee_per_order, units=request.units_per_order),
            freight=amount(request.freight, request.freight_currency or home_code),
            packaging=amount(request.packaging, request.packaging_currency or home_code),
            other_costs=amount(request.other_costs, request.other_costs_currency or home_code),
            fulfilment=amount(request.fulfilment),
            insurance=amount(request.insurance),
            insurance_rate=share(request.insurance_percent),
            brokerage=amount(request.brokerage_per_shipment, units=request.units_per_shipment),
            customs_value=request.customs_value,
            duty_rate=share(request.duty_rate_percent),
            duty_payer=Payer.BUYER if request.selling_method is SellingMethod.IN_US_DAP else Payer.SELLER,
            advertising=amount(request.advertising_per_unit),
            advertising_rate=share(request.advertising_percent),
            fx=fx,
            fx_fee_rate=share(request.fx_fee_percent),
            returns=Returns(
                rate=share(request.return_rate_percent),
                refund_share=share(request.refund_percent, one),
                fee_refund_share=share(request.fee_refund_percent, one),
                return_shipping=request.return_shipping or ZERO,
                recovered_value=request.recovered_value or ZERO,
            ),
        )


def run_date_for(entered_on: date | None, now: datetime | None = None) -> date:
    """Today, in UTC, except that a rate entered "today" somewhere ahead of UTC
    (India is 5½ hours ahead) counts as today and not as a future date."""
    now = now or datetime.now(timezone.utc)
    latest = (now + timedelta(hours=14)).date()  # the furthest-ahead time zone
    if entered_on is not None and now.date() < entered_on <= latest:
        return entered_on
    return now.date()


# ------------------------------------------------------------ the quick estimate
def quick_estimate(inputs: CostModelInputs) -> UnitEconomicsResult:
    """The protected engine on the seven inputs today's Studio has."""
    with localcontext(make_context()):
        shipping = inputs.freight if inputs.lane is Lane.IN_US else inputs.fulfilment
        product = to_selling(inputs, inputs.product_cost)
        shipping_cost = to_selling(inputs, shipping)
        other = to_selling(inputs, inputs.other_costs) + to_selling(inputs, inputs.packaging)
        platform = inputs.marketplace_fee_rate * HUNDRED
        payment = inputs.payment_fee_rate * HUNDRED
    return calculate_unit_economics(
        product_cost=float(product),
        shipping_cost=float(shipping_cost),
        other_fixed_costs=float(other),
        selling_price=float(inputs.price),
        platform_fee_percent=float(platform),
        payment_fee_percent=float(payment),
    )


# ------------------------------------------------------------ the steps
@dataclass(frozen=True)
class Step:
    key: str
    kind: str  # "start", "change" or "end"
    amount: Decimal  # rounded for display; the shown amounts add up exactly
    after: Decimal  # running total, rounded for display


@dataclass(frozen=True)
class FullCosts:
    inputs: CostModelInputs
    result: CostModelResult
    quick: UnitEconomicsResult
    steps: tuple[Step, ...]

    @property
    def quick_profit(self) -> Decimal:
        return self.steps[0].amount

    @property
    def quick_margin(self) -> Decimal:
        return _shown(_decimal(self.quick.profit_margin_percent))

    @property
    def quick_break_even(self) -> Decimal | None:
        found = self.quick.break_even_selling_price
        return _shown(_decimal(found.price)) if isinstance(found, BreakEvenPrice) else None


def _decimal(value: float) -> Decimal:
    return Decimal(repr(value))


def _shown(value: Decimal) -> Decimal:
    return round_amount(value, CENT_PLACES)


def changes(inputs: CostModelInputs, result: CostModelResult) -> list[tuple[str, Decimal]]:
    """Each cost the quick estimate leaves out, as an unrounded change in profit.

    Amounts are the evaluator's own cost lines with the sign turned round. The
    one exception is ``fee_base``: the quick estimate charges fees on the price
    with VAT, so fees charged without VAT give the difference back.
    """
    lines = {line.key: line.amount for line in result.lines if line.counted}
    out = [("sales_tax", -result.sales_tax)]
    if inputs.fee_base is FeeBase.PRICE_WITHOUT_TAX:
        out.append(("fee_base", (inputs.marketplace_fee_rate + inputs.payment_fee_rate) * result.sales_tax))
    keys = ["order_fee", "payment_order_fee"]
    if inputs.lane is Lane.IN_US:
        keys.append("fulfilment")  # UK: already the quick estimate's shipping cost
    keys += ["insurance", "brokerage", "customs_duty", "fx_cost", "advertising", "returns"]
    out += [(key, -lines[key]) for key in keys if key in lines]
    return [(key, amount) for key, amount in out if amount != 0]


def build_steps(
    inputs: CostModelInputs, result: CostModelResult, quick: UnitEconomicsResult
) -> tuple[Step, ...]:
    with localcontext(make_context()):
        start = _decimal(quick.net_profit_per_unit)
        parts = changes(inputs, result)

        # Unrounded: the steps must lead to the profit after full costs. The engine uses
        # floats, so allow their noise, relative to the size of the figures.
        scale = max(Decimal(1), result.price, _decimal(quick.total_costs), abs(result.expected_profit))
        gap = result.expected_profit - start - sum((amount for _, amount in parts), ZERO)
        if abs(gap) > scale * Decimal("1e-9"):
            raise ReconciliationError(f"steps miss the profit after full costs by {gap}")

        # Displayed: rounded steps, with any missing cent shown as its own step.
        running = _shown(start)
        steps = [Step("quick_estimate", "start", running, running)]
        for key, amount in parts:
            shown = _shown(amount)
            running += shown
            steps.append(Step(key, "change", shown, running))
        end = result.display.expected_profit
        if running != end:
            steps.append(Step("rounding", "change", end - running, end))
        steps.append(Step("real_profit", "end", end, end))
        return tuple(steps)


def evaluate_full_costs(request: FullCostsRequest, now: datetime | None = None) -> FullCosts:
    inputs = to_inputs(request)
    try:
        result = evaluate(inputs, run_date=run_date_for(request.rate_entered_on, now))
    except CostModelInputError as exc:
        raise _translate(exc) from exc
    quick = quick_estimate(inputs)
    return FullCosts(inputs, result, quick, build_steps(inputs, result, quick))
