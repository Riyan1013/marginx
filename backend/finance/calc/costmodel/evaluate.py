"""Cost model 2.0 evaluator (docs/COST-MODEL.md sections 4, 5 and 8).

Independent of the legacy engine: it never imports it. Parity with the legacy
engine is checked in tests only (section 15.2).

Everything is calculated on unrounded ``Decimal`` values in the project's
calculation context (precision 60, traps on). Rounding happens only when the
display values are built (amendment CM-1).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal, localcontext

from ..costlines.vocab import Payer
from ..money import make_context, round_amount
from .breakeven import linear_root, solve_price, solve_rate
from .inputs import (
    EITHER_CURRENCY_AMOUNTS,
    CostModelInputError,
    CostModelInputs,
    Problem,
    to_selling,
    validate,
)
from .result import CostModelResult, Display, Line, Warning
from .vocab import (
    CALCULATION_VERSION,
    MINOR_UNITS,
    RATE_SOURCE_TYPED,
    RATE_WARNING_AFTER_DAYS,
    RATE_WARNING_TEXT,
    LOSS_UNDER_A_CENT,
    PROFIT_UNDER_A_CENT,
    STATUS_ZERO_TOLERANCE,
    Code,
    CostCurrency,
    FeeBase,
    Quote,
    ResultStatus,
    TaxAccountedBy,
)

ZERO = Decimal(0)
ONE = Decimal(1)
HUNDRED = Decimal(100)


@dataclass(frozen=True)
class _Point:
    """Every unrounded quantity of the model at one price ``x``."""

    price: Decimal
    price_without_tax: Decimal
    sales_tax: Decimal
    marketplace_fee: Decimal
    payment_fee: Decimal
    order_fee: Decimal
    fees: Decimal
    payout: Decimal
    fx_fee: Decimal
    advertising: Decimal
    profit_if_kept: Decimal
    returned_payout: Decimal
    returned_fx_fee: Decimal
    returned_result: Decimal
    returns_line: Decimal
    expected_profit: Decimal


class _Model:
    """The price-independent part of one run, and the steps of section 5."""

    def __init__(self, inputs: CostModelInputs):
        self.inputs = inputs
        self.t = inputs.price_tax_rate
        self.converting = inputs.resolved_home_currency != inputs.selling_currency
        margin_in_rate = inputs.fx is not None and inputs.fx.includes_provider_margin
        self.phi = inputs.fx_fee_rate if self.converting and not margin_in_rate else ZERO
        self.fee_rate = inputs.marketplace_fee_rate + inputs.payment_fee_rate
        self.marketplace_accounts = inputs.tax_accounted_by is TaxAccountedBy.MARKETPLACE

        # Step 1: convert costs to the selling currency (per unit).
        self.product = to_selling(inputs, inputs.product_cost)
        self.freight = to_selling(inputs, inputs.freight)
        self.packaging = to_selling(inputs, inputs.packaging)
        self.other = to_selling(inputs, inputs.other_costs)
        self.fulfilment = to_selling(inputs, inputs.fulfilment)
        self.brokerage = to_selling(inputs, inputs.brokerage)
        self.marketplace_order_fee = to_selling(inputs, inputs.order_fee)
        self.payment_order_fee = to_selling(inputs, inputs.payment_order_fee)
        self.order_fee = self.marketplace_order_fee + self.payment_order_fee
        self.advertising_flat = to_selling(inputs, inputs.advertising)
        customs = inputs.customs_value if inputs.customs_value is not None else ZERO
        self.insurance = to_selling(inputs, inputs.insurance) + inputs.insurance_rate * customs

        # Step 3: duty on the typed customs value; counted only when the seller pays.
        self.duty = inputs.duty_rate * customs
        self.seller_duty = self.duty if inputs.duty_payer is Payer.SELLER else ZERO

        # Outbound costs already spent on a returned order (section 8).
        self.outbound = (
            self.freight + self.packaging + self.other + self.fulfilment
            + self.insurance + self.brokerage + self.seller_duty + self.advertising_flat
        )

        # Recovered stock value matters only when orders are returned.
        self.recovered = inputs.returns.recovered_value if inputs.returns.rate > 0 else ZERO

        # S: home-currency costs per unit, in the home currency (section 10.2).
        self.home_costs = sum(
            (getattr(inputs, name).value / getattr(inputs, name).units
             for name in EITHER_CURRENCY_AMOUNTS
             if getattr(inputs, name).currency is CostCurrency.HOME),
            ZERO,
        )

    def at(self, x: Decimal) -> _Point:
        inp = self.inputs
        r = inp.returns

        # Step 2: remove tax included in the price.
        x_net = x / (ONE + self.t)
        sales_tax = x - x_net

        # Step 4: fees.
        base = x if inp.fee_base is FeeBase.PRICE_WITH_TAX else x_net
        marketplace_fee = inp.marketplace_fee_rate * base
        payment_fee = inp.payment_fee_rate * base
        percentage_fees = marketplace_fee + payment_fee
        fees = percentage_fees + self.order_fee

        # Step 5: payout.
        received = x_net if self.marketplace_accounts else x
        payout = received - fees

        # Step 6: FX fee on the converted payout (none on a negative payout).
        fx_fee = self.phi * max(ZERO, payout)

        # Step 7: profit if kept.
        advertising = self.advertising_flat + inp.advertising_rate * x_net
        profit_if_kept = (
            x_net - fees - fx_fee - self.product - self.freight - self.packaging
            - self.other - self.fulfilment - self.insurance - self.brokerage
            - self.seller_duty - advertising
        )

        # Step 8: expected returns, last (section 8).
        kept_share = ONE - r.refund_share
        fees_kept = (ONE - r.fee_refund_share) * percentage_fees
        returned_payout = kept_share * received - fees_kept - self.order_fee
        returned_fx_fee = self.phi * max(ZERO, returned_payout)
        returned_result = (
            kept_share * x_net - fees_kept - self.order_fee - returned_fx_fee
            - self.outbound - inp.advertising_rate * x_net - self.product
            + self.recovered - r.return_shipping
        )
        returns_line = r.rate * (profit_if_kept - returned_result)
        expected_profit = profit_if_kept - returns_line

        return _Point(
            price=x,
            price_without_tax=x_net,
            sales_tax=sales_tax,
            marketplace_fee=marketplace_fee,
            payment_fee=payment_fee,
            order_fee=self.order_fee,
            fees=fees,
            payout=payout,
            fx_fee=fx_fee,
            advertising=advertising,
            profit_if_kept=profit_if_kept,
            returned_payout=returned_payout,
            returned_fx_fee=returned_fx_fee,
            returned_result=returned_result,
            returns_line=returns_line,
            expected_profit=expected_profit,
        )

    def expected_at(self, x: Decimal) -> Decimal:
        return self.at(x).expected_profit

    def breakpoints(self) -> tuple[Decimal | None, ...]:
        """Prices where the kept or the returned payout changes sign."""
        if self.phi == 0:
            return ()
        return (
            linear_root(lambda x: self.at(x).payout),
            linear_root(lambda x: self.at(x).returned_payout),
        )


def evaluate(inputs: CostModelInputs, *, run_date: date | None = None) -> CostModelResult:
    """Run cost model 2.0 on validated inputs.

    ``run_date`` is the date of the run, used only for the 5-day rate warning.
    The evaluator reads no clock, so the same inputs always give the same result.
    """
    validate(inputs)
    if run_date is not None and type(run_date) is not date:
        raise CostModelInputError((Problem(Code.INVALID_INPUT, "run_date", "must be a date"),))
    fx = inputs.fx
    if fx is not None and fx.entered_on is not None and run_date is not None and fx.entered_on > run_date:
        raise CostModelInputError((Problem(
            Code.INVALID_INPUT, "fx.entered_on", "a rate cannot be entered after the run date"
        ),))
    with localcontext(make_context()):
        return _evaluate(inputs, run_date)


def expected_profit_at(inputs: CostModelInputs, price: Decimal) -> Decimal:
    """Unrounded expected profit at another price, with every other input unchanged."""
    validate(inputs)
    with localcontext(make_context()):
        return _Model(inputs).expected_at(price)


def _evaluate(inputs: CostModelInputs, run_date: date | None) -> CostModelResult:
    model = _Model(inputs)
    p = model.at(inputs.price)
    selling = inputs.selling_currency
    home = inputs.resolved_home_currency
    places = MINOR_UNITS[selling]

    def show(value: Decimal) -> Decimal:
        return round_amount(value, places)

    seller = Payer.SELLER
    duty_payer = inputs.duty_payer
    tax_payer = Payer.BUYER
    candidates = (
        ("product_cost", "product_cost", seller, model.product, True),
        ("freight", "freight", seller, model.freight, False),
        ("packaging", "packaging", seller, model.packaging, False),
        ("other", "other", seller, model.other, False),
        ("fulfilment", "fulfilment", seller, model.fulfilment, False),
        ("insurance", "insurance", seller, model.insurance, False),
        ("brokerage", "brokerage", seller, model.brokerage, False),
        ("customs_duty", "customs_duty", duty_payer, model.duty, False),
        ("sales_tax", "sales_tax", tax_payer, p.sales_tax, False),
        ("marketplace_fee", "marketplace_fee", seller, p.marketplace_fee, True),
        ("payment_fee", "payment_fee", seller, p.payment_fee, True),
        ("order_fee", "marketplace_fee", seller, model.marketplace_order_fee, False),
        ("payment_order_fee", "payment_fee", seller, model.payment_order_fee, False),
        ("fx_cost", "fx_cost", seller, p.fx_fee, False),
        ("advertising", "advertising", seller, p.advertising, False),
        ("returns", "returns", seller, p.returns_line, False),
    )
    lines = tuple(
        Line(
            key=key,
            category=category,
            payer=payer,
            amount=amount,
            display=show(amount),
            counted=payer is Payer.SELLER,
        )
        for key, category, payer, amount, always in candidates
        if always or amount != 0
    )

    margin = p.expected_profit / p.price_without_tax * HUNDRED
    margin_with_tax = p.expected_profit / p.price * HUNDRED

    fx = inputs.fx
    home_profit: Decimal | None = None
    if model.converting and fx is not None:
        if fx.quote is Quote.SOURCE_PER_TARGET:
            home_profit = p.expected_profit * fx.rate
        else:
            home_profit = p.expected_profit / fx.rate

    display = Display(
        price=show(p.price),
        price_without_tax=show(p.price_without_tax),
        sales_tax=show(p.sales_tax),
        payout=show(p.payout),
        profit_if_kept=show(p.profit_if_kept),
        returned_result=show(p.returned_result),
        returns_line=show(p.returns_line),
        expected_profit=show(p.expected_profit),
        margin_percent=round_amount(margin, 2),
        margin_with_tax_percent=round_amount(margin_with_tax, 2),
        home_profit=None if home_profit is None else round_amount(home_profit, MINOR_UNITS[home]),
    )

    counted_display = sum((line.display for line in lines if line.counted), ZERO)
    rounded_for_display = (
        display.price_without_tax - counted_display != display.expected_profit
        or display.price_without_tax + display.sales_tax != display.price
    )

    warnings: list[Warning] = []
    if p.returns_line < 0:
        warnings.append(Warning(
            Code.RETURNS_IMPROVE_PROFIT,
            "Expected returns raise profit: a returned order does better than a kept one.",
        ))
    if (
        fx is not None and fx.entered_on is not None and run_date is not None
        and (run_date - fx.entered_on).days > RATE_WARNING_AFTER_DAYS
    ):
        warnings.append(Warning(Code.RATE_ENTERED_OVER_5_DAYS_AGO, RATE_WARNING_TEXT))

    # Status follows the unrounded profit (CM-1), not the displayed one.
    # Only calculation residue counts as zero (STATUS_ZERO_TOLERANCE).
    if p.expected_profit > STATUS_ZERO_TOLERANCE:
        status = ResultStatus.PROFITABLE
    elif p.expected_profit < -STATUS_ZERO_TOLERANCE:
        status = ResultStatus.LOSS
    else:
        status = ResultStatus.BREAK_EVEN
    # A label that agrees with a profit displayed as 0.00.
    status_note = None
    if display.expected_profit == 0 and status is ResultStatus.LOSS:
        status_note = LOSS_UNDER_A_CENT
    elif display.expected_profit == 0 and status is ResultStatus.PROFITABLE:
        status_note = PROFIT_UNDER_A_CENT

    return CostModelResult(
        calculation_version=CALCULATION_VERSION,
        rate_source=RATE_SOURCE_TYPED if fx is not None else None,
        rate_entered_on=fx.entered_on if fx is not None else None,
        includes_provider_margin=bool(fx is not None and fx.includes_provider_margin),
        selling_currency=selling,
        home_currency=home,
        lines=lines,
        price=p.price,
        price_without_tax=p.price_without_tax,
        sales_tax=p.sales_tax,
        payout=p.payout,
        fx_fee=p.fx_fee,
        profit_if_kept=p.profit_if_kept,
        returned_payout=p.returned_payout,
        returned_result=p.returned_result,
        returns_line=p.returns_line,
        expected_profit=p.expected_profit,
        margin_percent=margin,
        margin_with_tax_percent=margin_with_tax,
        home_profit=home_profit,
        break_even_price=solve_price(model.expected_at, model.breakpoints()),
        break_even_rate=solve_rate(
            p.expected_profit,
            model.home_costs,
            fx.rate if fx is not None else None,
            fx.quote if fx is not None else None,
        ),
        status=status,
        status_note=status_note,
        warnings=tuple(warnings),
        rounded_for_display=rounded_for_display,
        display=display,
    )
