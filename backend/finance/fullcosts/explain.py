"""Labels, rules, bases and sentences for the Full costs screen.

Words only. Amounts quoted here are the evaluator's own display values or the
typed inputs; nothing new is calculated. Tax wording follows docs/COST-MODEL.md
section 7, where every item is marked "Needs professional check".
"""

from __future__ import annotations

from decimal import Decimal

from ..calc.costmodel import (
    Amount,
    BreakEvenPriceKind,
    BreakEvenRateKind,
    CostCurrency,
    CostModelInputs,
    CostModelResult,
    FeeBase,
    Line,
    Quote,
    ResultStatus,
)
from ..calc.costmodel.vocab import LEGACY_CALCULATION_VERSION
from ..calc.money import to_plain_string
from .schemas import (
    AssumptionOut,
    BreakEvenPriceOut,
    BreakEvenRateOut,
    BuyerCostOut,
    FullCostsRequest,
    FullCostsResponse,
    LineOut,
    MessageOut,
    QuickEstimateOut,
    ResultOut,
    SellingMethod,
    StepOut,
)
from .service import FullCosts

NOTICE = "Estimate. Tax and duty rules have not been professionally checked."

SYMBOLS = {"USD": "$", "GBP": "£", "INR": "₹", "EUR": "€"}

LABELS = {
    "product_cost": "Product cost",
    "freight": "Freight",
    "packaging": "Packaging",
    "other": "Other costs",
    "fulfilment": "Fulfilment",
    "insurance": "Insurance",
    "brokerage": "Customs brokerage",
    "customs_duty": "Import duty",
    "sales_tax": "VAT in the price",
    "marketplace_fee": "Marketplace fee",
    "payment_fee": "Payment fee",
    "order_fee": "Marketplace fee per order",
    "payment_order_fee": "Payment fee per order",
    "fx_cost": "Currency conversion fee",
    "advertising": "Advertising",
    "returns": "Expected returns",
    "fee_base": "Fees charged without VAT",
    "rounding": "Rounding",
    "quick_estimate": "Quick estimate",
    "real_profit": "Profit after full costs",
}


def money(value: Decimal, currency: str) -> str:
    """"$1,680.00", "-£2.13". Keeps typed decimals beyond two ("$0.125")."""
    exponent = value.as_tuple().exponent
    assert isinstance(exponent, int)
    places = max(2, -exponent)
    text = f"{SYMBOLS[currency]}{abs(value):,.{places}f}"
    return f"-{text}" if value < 0 else text


def plain(value: Decimal) -> str:
    """"12", "2.9", "0.5": no trailing zeros, no exponent."""
    text = format(value, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def percent(fraction: Decimal) -> str:
    return f"{plain(fraction * 100)}%"


# ------------------------------------------------------------ rules and bases
def _typed(inputs: CostModelInputs, amount: Amount) -> tuple[str, str]:
    """Rule and base of a typed per-unit amount."""
    selling = inputs.selling_currency
    if amount.currency is CostCurrency.SELLING or inputs.fx is None:
        return "Amount you typed", f"{money(amount.value, selling)} per unit"
    sign = "÷" if inputs.fx.quote is Quote.SOURCE_PER_TARGET else "×"
    home = inputs.resolved_home_currency
    return (
        f"Amount you typed, converted to {selling}",
        f"{money(amount.value, home)} per unit {sign} {plain(inputs.fx.rate)}",
    )


def _shared(inputs: CostModelInputs, amount: Amount, basis: str) -> tuple[str, str]:
    text = money(amount.value, inputs.selling_currency)
    if amount.units == 1:
        return f"Fixed amount per {basis}, 1 unit each", f"{text} per {basis}"
    return f"Fixed amount per {basis}, shared by its units", f"{text} per {basis} ÷ {amount.units} units"


def _price_name(inputs: CostModelInputs, with_tax: bool) -> str:
    if inputs.price_tax_rate == 0:
        return "price"
    return "price with VAT" if with_tax else "price without VAT"


def _rule_and_base(key: str, inputs: CostModelInputs, result: CostModelResult) -> tuple[str, str]:
    selling = inputs.selling_currency
    shown = result.display

    if key in ("marketplace_fee", "payment_fee"):
        rate = inputs.marketplace_fee_rate if key == "marketplace_fee" else inputs.payment_fee_rate
        with_tax = inputs.fee_base is FeeBase.PRICE_WITH_TAX
        name = _price_name(inputs, with_tax)
        value = shown.price if with_tax else shown.price_without_tax
        return f"{percent(rate)} of the {name}", f"{name.capitalize().replace('vat', 'VAT')} {money(value, selling)}"
    if key == "order_fee":
        return _shared(inputs, inputs.order_fee, "order")
    if key == "payment_order_fee":
        return _shared(inputs, inputs.payment_order_fee, "order")
    if key == "brokerage":
        return _shared(inputs, inputs.brokerage, "shipment")
    if key == "customs_duty":
        assert inputs.customs_value is not None
        return (
            f"{percent(inputs.duty_rate)} of the customs value",
            f"Customs value {money(inputs.customs_value, selling)}",
        )
    if key == "sales_tax":
        return (
            f"{percent(inputs.price_tax_rate)} VAT, already inside the price",
            f"Price with VAT {money(shown.price, selling)}",
        )
    if key == "fx_cost":
        return f"{percent(inputs.fx_fee_rate)} of the payout", f"Payout {money(shown.payout, selling)}"
    if key == "insurance":
        rules, bases = [], []
        if inputs.insurance.value:
            rules.append("Amount you typed")
            bases.append(f"{money(inputs.insurance.value, selling)} per unit")
        if inputs.insurance_rate:
            assert inputs.customs_value is not None
            rules.append(f"{percent(inputs.insurance_rate)} of the customs value")
            bases.append(f"customs value {money(inputs.customs_value, selling)}")
        return _joined(rules, bases)
    if key == "advertising":
        rules, bases = [], []
        if inputs.advertising.value:
            rules.append("Amount you typed")
            bases.append(f"{money(inputs.advertising.value, selling)} per unit")
        if inputs.advertising_rate:
            name = _price_name(inputs, False)
            rules.append(f"{percent(inputs.advertising_rate)} of the {name}")
            bases.append(f"{name} {money(shown.price_without_tax, selling)}")
        return _joined(rules, bases)
    if key == "returns":
        return (
            f"{percent(inputs.returns.rate)} of orders × the gap between a kept and a returned order",
            f"Kept {money(shown.profit_if_kept, selling)}, returned {money(shown.returned_result, selling)}",
        )
    return _typed(inputs, getattr(inputs, "other_costs" if key == "other" else key))


def _joined(rules: list[str], bases: list[str]) -> tuple[str, str]:
    base = ", ".join(bases)
    rule = " + ".join([rules[0], *(r[:1].lower() + r[1:] for r in rules[1:])])
    return rule, base[:1].upper() + base[1:]


# ------------------------------------------------------------ not your cost
def _not_your_cost(request: FullCostsRequest, inputs: CostModelInputs, result: CostModelResult) -> list[BuyerCostOut]:
    method = request.selling_method
    buyer = {line.key: line for line in result.lines if not line.counted}

    def item(line: Line, explanation: str) -> BuyerCostOut:
        rule, base = _rule_and_base(line.key, inputs, result)
        return BuyerCostOut(key=line.key, label=LABELS[line.key], amount=to_plain_string(line.display),
                            rule=rule, base=base, explanation=explanation)

    if not method.is_india:
        if "sales_tax" not in buyer:
            return []
        who = (
            "The marketplace keeps it and pays it to the tax office."
            if method is SellingMethod.GB_GB_MARKETPLACE_VAT
            else "It arrives in your payout, and you pay it to the tax office."
        )
        return [item(buyer["sales_tax"], f"The buyer pays this as part of the price. {who}")]

    out = []
    if method is SellingMethod.IN_US_DAP:
        explanation = "The buyer pays this on delivery. It does not reduce your profit."
        if "customs_duty" in buyer:
            out.append(item(buyer["customs_duty"], explanation))
        elif request.customs_value is not None and request.duty_rate_percent is not None:
            out.append(BuyerCostOut(key="customs_duty", label=LABELS["customs_duty"], amount="0.00",
                                    rule=f"{percent(inputs.duty_rate)} of the customs value",
                                    base=f"Customs value {money(request.customs_value, 'USD')}",
                                    explanation=explanation))
        else:
            out.append(BuyerCostOut(
                key="customs_duty", label=LABELS["customs_duty"], amount=None,
                rule="Duty rate × customs value", base="Needs both",
                explanation=f"{explanation} To see the amount, type a customs value and a duty rate under More costs."))
    out.append(BuyerCostOut(
        key="us_sales_tax", label="US sales tax", amount=None,
        rule="Added at checkout", base="Not part of your price",
        explanation="Assumed to be collected and paid by the marketplace, on top of your price."))
    return out


# ------------------------------------------------------------ steps and sentences
_STEP_DETAIL = {
    "sales_tax": "Part of what the buyer pays, but it goes to the tax office",
    "fee_base": "The quick estimate charges fees on the price with VAT",
    "rounding": "Each figure here is rounded to the cent",
}


def _step_detail(key: str, inputs: CostModelInputs, result: CostModelResult) -> str:
    if key == "quick_estimate":
        return "Product, shipping, other costs and percentage fees only"
    if key == "real_profit":
        return "After every cost you entered"
    return _STEP_DETAIL.get(key) or _rule_and_base(key, inputs, result)[0]


def _reasons(costs: FullCosts) -> list[MessageOut]:
    inputs, result = costs.inputs, costs.result
    selling = inputs.selling_currency
    out: list[MessageOut] = []

    missing = [step for step in costs.steps if step.kind == "change" and step.key != "rounding"]
    full_profit = result.display.expected_profit
    difference = costs.quick_profit - full_profit
    # "Higher" or "lower" would be unclear beside a loss.
    down, up = ("worse", "better") if min(costs.quick_profit, full_profit) < 0 else ("less", "more")
    compared = (
        f"The quick estimate shows {_outcome(costs.quick_profit, selling)}. "
        f"With full costs it is {_outcome(full_profit, selling)}, "
        f"{money(abs(difference), selling)} {down if difference > 0 else up}."
    )
    if not missing:
        out.append(MessageOut(code="NO_MISSING_COSTS", message=(
            "The quick estimate already covers everything you pay here.")))
    elif all(step.amount == 0 for step in missing):
        out.append(MessageOut(code="NO_DIFFERENCE", message=(
            f"What the quick estimate leaves out comes to less than {money(Decimal('0.01'), selling)} here.")))
    elif difference > 0:
        largest = min(missing, key=lambda step: step.amount)
        biggest = (
            f" Biggest thing it leaves out: {_in_sentence(LABELS[largest.key])}, {money(-largest.amount, selling)}."
            if largest.amount < 0 else ""
        )
        out.append(MessageOut(code="MISSING_COSTS", message=compared + biggest))
    elif difference < 0:
        out.append(MessageOut(code="QUICK_ESTIMATE_TOO_LOW", message=compared))
    else:
        out.append(MessageOut(code="NO_DIFFERENCE", message=(
            "What the quick estimate leaves out cancels out here.")))

    price = result.break_even_price
    if price.kind is BreakEvenPriceKind.IMPOSSIBLE:
        out.append(MessageOut(code="NO_BREAK_EVEN_PRICE", message=(
            "No price breaks even: the costs that grow with the price take all of it.")))
    elif result.status is ResultStatus.LOSS:
        assert price.price is not None
        out.append(MessageOut(code="LOSS", message=(
            f"You lose money at this price. You need at least {money(price.price, selling)} to break even.")))
    return out


def _outcome(value: Decimal, currency: str) -> str:
    """"a profit of $60.00", "a loss of $1.60", "$0.00"."""
    if value == 0:
        return money(value, currency)
    return f"a {'loss' if value < 0 else 'profit'} of {money(abs(value), currency)}"


def _in_sentence(label: str) -> str:
    return label if label.startswith("VAT") else label[:1].lower() + label[1:]


_NOT_INCLUDED_INDIA = (
    "Not included: income tax, storage fees, chargebacks, US processing and harbour fees, Indian GST refunds "
    "and export incentives. You can add storage, processing and harbour fees under Other costs."
)
_NOT_INCLUDED_UK = (
    "Not included: income tax, storage fees and chargebacks. You can add storage under Other costs."
)


def _assumptions(method: SellingMethod, inputs: CostModelInputs) -> list[AssumptionOut]:
    """The few that matter most for this way of selling, then the rest. What is
    not included, and how returns are treated, are always among the first."""
    top: list[str] = []
    rest: list[str] = []
    if method.is_india:
        top.append("Your price is without US sales tax.")
        if method is SellingMethod.IN_US_DDP:
            top.append("You pay duty from your own money, not from the payout. Duty is not refunded on returns.")
            rest.append("Duty uses the customs value you typed, even at another price. The break-even price does too.")
        rest.append("One exchange rate is used for both your costs and your payout.")
    else:
        top += [
            "Your price includes VAT." if inputs.price_tax_rate else "There is no VAT in your price.",
            "If you are not VAT-registered and charge no VAT, set the VAT rate to 0 and type fees and costs "
            "including their VAT.",
        ]
        rest += [
            "Every cost is typed in GBP, without VAT you can claim back.",
            "Your stock is already in the UK. Import costs you paid earlier belong in the product cost.",
        ]
    if inputs.fx is not None:
        if not method.is_india:
            rest.append("Your payout is converted at the exchange rate in your figures.")
        if inputs.fx.includes_provider_margin:
            rest.append("Your exchange rate already includes the provider's fee, so no separate conversion fee is counted.")
    top.append(_NOT_INCLUDED_INDIA if method.is_india else _NOT_INCLUDED_UK)
    r = inputs.returns
    if r.rate > 0:
        refund = "a full refund" if r.refund_share == 1 else f"{percent(r.refund_share)} of the price refunded"
        fees = (
            "percentage fees returned to you" if r.fee_refund_share == 1
            else f"{percent(r.fee_refund_share)} of percentage fees returned to you"
        )
        selling = inputs.selling_currency
        shipping = (
            f"{money(r.return_shipping, selling)} return shipping" if r.return_shipping
            else "no return shipping cost"
        )
        stock = (
            f"returned stock worth {money(r.recovered_value, selling)}" if r.recovered_value
            else "returned stock not resold"
        )
        top.append(f"Each return: {refund}, {fees}, {shipping}, {stock}. Fees per order are not returned.")
    return [AssumptionOut(text=text, important=True) for text in top] + [
        AssumptionOut(text=text, important=False) for text in rest
    ]


# ------------------------------------------------------------ the response
def build_response(request: FullCostsRequest, costs: FullCosts) -> FullCostsResponse:
    inputs, result, shown = costs.inputs, costs.result, costs.result.display
    price, rate = result.break_even_price, result.break_even_rate
    text = to_plain_string

    def optional(value: Decimal | None) -> str | None:
        return None if value is None else text(value)

    lines = []
    for line in result.lines:
        if not line.counted:
            continue
        rule, base = _rule_and_base(line.key, inputs, result)
        lines.append(LineOut(key=line.key, label=LABELS[line.key], amount=text(line.display), rule=rule, base=base))

    return FullCostsResponse(
        calculation_version=result.calculation_version,
        selling_method=request.selling_method,
        selling_currency=result.selling_currency,
        home_currency=result.home_currency,
        exchange_rate_quote=inputs.fx.quote if inputs.fx else None,
        exchange_rate=plain(inputs.fx.rate) if inputs.fx else None,
        rate_source=result.rate_source,
        rate_entered_on=result.rate_entered_on,
        includes_provider_margin=result.includes_provider_margin,
        result=ResultOut(
            profit=text(shown.expected_profit),
            profit_exact=text(result.expected_profit),
            status=result.status.value,
            status_note=result.status_note,
            margin_percent=text(shown.margin_percent),
            margin_with_tax_percent=text(shown.margin_with_tax_percent),
            break_even_price=BreakEvenPriceOut(
                possible=price.kind is BreakEvenPriceKind.PRICE,
                price=optional(price.price), exact=optional(price.exact)),
            break_even_rate=BreakEvenRateOut(
                kind=rate.kind.value,
                rate=optional(rate.display) if rate.kind is BreakEvenRateKind.RATE else None,
                cushion_percent=optional(rate.cushion_display) if rate.kind is BreakEvenRateKind.RATE else None),
            home_profit=optional(shown.home_profit),
            price=text(shown.price),
            price_without_tax=text(shown.price_without_tax),
            tax_in_price=text(shown.sales_tax),
            payout=text(shown.payout),
            profit_if_kept=text(shown.profit_if_kept),
            returned_result=text(shown.returned_result),
            rounded_for_display=result.rounded_for_display,
        ),
        lines=lines,
        not_your_cost=_not_your_cost(request, inputs, result),
        quick_estimate=QuickEstimateOut(
            calculation_version=LEGACY_CALCULATION_VERSION,
            profit=text(costs.quick_profit),
            margin_percent=text(costs.quick_margin),
            break_even_price=optional(costs.quick_break_even),
        ),
        steps=[
            StepOut(key=step.key, kind=step.kind, label=LABELS[step.key],
                    detail=_step_detail(step.key, inputs, result),
                    amount=text(step.amount), after=text(step.after))
            for step in costs.steps
        ],
        difference=text(costs.quick_profit - shown.expected_profit),
        reasons=_reasons(costs),
        warnings=[MessageOut(code=w.code.value, message=w.message) for w in result.warnings],
        assumptions=_assumptions(request.selling_method, inputs),
        notice=NOTICE,
    )
