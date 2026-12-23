"""Inputs of cost model 2.0 and their validation (docs/COST-MODEL.md).

All amounts and rates are ``Decimal``. Rates are fractions: 12% is
``Decimal("0.12")``. Every amount is per unit unless ``units`` says how many
units it covers (an order or a shipment), in which case it is divided by
``units`` (``units_in_basis``).

Validation collects every problem and raises one :class:`CostModelInputError`.
"""

from __future__ import annotations

from dataclasses import dataclass, field, fields
from datetime import date
from decimal import Decimal, localcontext

from ..money import (
    FX_RATE_MAX_FRACTION_DIGITS,
    FX_RATE_MAX_TOTAL_DIGITS,
    MONEY_MAX_FRACTION_DIGITS,
    MONEY_MAX_VALUE,
    RULE_RATE_MAX_FRACTION_DIGITS,
    RULE_RATE_MAX_VALUE,
    make_context,
)

from ..costlines.vocab import Payer
from .vocab import (
    DUTY_PAYERS,
    LANE_DEFAULT_HOME_CURRENCY,
    LANE_HOME_CURRENCIES,
    LANE_SELLING_CURRENCY,
    Code,
    CostCurrency,
    FeeBase,
    Lane,
    Quote,
    TaxAccountedBy,
)

ZERO = Decimal(0)
ONE = Decimal(1)


@dataclass(frozen=True)
class Amount:
    """A typed amount, in the selling or the home currency, covering ``units`` units."""

    value: Decimal = ZERO
    currency: CostCurrency = CostCurrency.SELLING
    units: int = 1


NONE = Amount()


@dataclass(frozen=True)
class ExchangeRate:
    """The one typed rate between the selling and the home currency (section 6)."""

    rate: Decimal
    quote: Quote = Quote.SOURCE_PER_TARGET
    includes_provider_margin: bool = False
    entered_on: date | None = None


@dataclass(frozen=True)
class Returns:
    """Return inputs and their defaults (section 8)."""

    rate: Decimal = ZERO
    refund_share: Decimal = ONE
    fee_refund_share: Decimal = ONE
    return_shipping: Decimal = ZERO  # selling currency
    recovered_value: Decimal = ZERO  # selling currency


@dataclass(frozen=True)
class CostModelInputs:
    lane: Lane
    price: Decimal  # as typed: without tax in IN_US, with VAT in GB_GB
    product_cost: Amount
    home_currency: str | None = None  # None: the lane default
    price_tax_rate: Decimal = ZERO  # t, the tax rate included in the price
    tax_accounted_by: TaxAccountedBy = TaxAccountedBy.SELLER
    fee_base: FeeBase = FeeBase.PRICE_WITH_TAX
    marketplace_fee_rate: Decimal = ZERO
    payment_fee_rate: Decimal = ZERO
    order_fee: Amount = NONE  # flat marketplace fee per order; units = units per order
    payment_order_fee: Amount = NONE  # flat payment fee per order; units = units per order
    freight: Amount = NONE
    packaging: Amount = NONE
    other_costs: Amount = NONE
    fulfilment: Amount = NONE
    insurance: Amount = NONE  # flat insurance
    insurance_rate: Decimal = ZERO  # of the typed customs value
    brokerage: Amount = NONE
    customs_value: Decimal | None = None  # typed, selling currency (T-A4)
    duty_rate: Decimal = ZERO
    duty_payer: Payer = Payer.SELLER  # pack default; DAP is Payer.BUYER
    advertising: Amount = NONE  # per unit
    advertising_rate: Decimal = ZERO  # of the price without tax
    fx: ExchangeRate | None = None
    fx_fee_rate: Decimal = ZERO  # phi, of the converted payout
    returns: Returns = field(default_factory=Returns)

    @property
    def selling_currency(self) -> str:
        return LANE_SELLING_CURRENCY[self.lane]

    @property
    def resolved_home_currency(self) -> str:
        if self.home_currency is None:
            return LANE_DEFAULT_HOME_CURRENCY[self.lane]
        return self.home_currency


#: Amounts typed only in the selling currency (section 4).
SELLING_ONLY_AMOUNTS = ("order_fee", "payment_order_fee", "fulfilment", "insurance", "brokerage", "advertising")
#: Amounts that may be typed in the home currency.
EITHER_CURRENCY_AMOUNTS = ("product_cost", "freight", "packaging", "other_costs")


@dataclass(frozen=True)
class Problem:
    code: Code
    field: str
    message: str


class CostModelInputError(ValueError):
    """One or more inputs are invalid. ``problems`` lists every one."""

    def __init__(self, problems: tuple[Problem, ...]):
        self.problems = problems
        super().__init__("; ".join(f"{p.field}: {p.message}" for p in problems))

    @property
    def codes(self) -> frozenset[Code]:
        return frozenset(p.code for p in self.problems)


def _is_decimal(value: object) -> bool:
    return isinstance(value, Decimal) and value.is_finite()


def validate(inputs: CostModelInputs) -> None:
    """Raise :class:`CostModelInputError` if any input is invalid."""
    problems: list[Problem] = []

    def bad(name: str, message: str, code: Code = Code.INVALID_INPUT) -> None:
        problems.append(Problem(code, name, message))

    if not isinstance(inputs, CostModelInputs):
        raise CostModelInputError((Problem(Code.INVALID_INPUT, "inputs", "not CostModelInputs"),))

    if not isinstance(inputs.lane, Lane):
        bad("lane", "must be a Lane")
        raise CostModelInputError(tuple(problems))

    # ---- plain numbers, within the money grammar limits (money package)
    limits = {
        "money": (MONEY_MAX_FRACTION_DIGITS, MONEY_MAX_VALUE, None),
        "rate": (RULE_RATE_MAX_FRACTION_DIGITS, RULE_RATE_MAX_VALUE, None),
        "fx": (FX_RATE_MAX_FRACTION_DIGITS, None, FX_RATE_MAX_TOTAL_DIGITS),
    }

    def number(name: str, value: object, low: Decimal | None = ZERO, high: Decimal | None = None,
               high_inclusive: bool = True, kind: str = "money") -> bool:
        if not _is_decimal(value):
            bad(name, "must be a finite Decimal")
            return False
        assert isinstance(value, Decimal)
        max_fraction, max_value, max_digits = limits[kind]
        exponent = value.as_tuple().exponent
        assert isinstance(exponent, int)
        fraction_digits = max(0, -exponent)
        if fraction_digits > max_fraction:
            bad(name, f"allows at most {max_fraction} decimal places")
            return False
        if max_value is not None and abs(value) > max_value:
            bad(name, f"must not exceed {max_value}")
            return False
        if max_digits is not None and len(value.as_tuple().digits) > max_digits:
            bad(name, f"allows at most {max_digits} digits")
            return False
        if low is not None and value < low:
            bad(name, f"must be at least {low}")
            return False
        if high is not None and (value > high if high_inclusive else value >= high):
            bad(name, f"must be {'at most' if high_inclusive else 'below'} {high}")
            return False
        return True

    if number("price", inputs.price) and inputs.price <= 0:
        bad("price", "must be greater than zero")
    number("price_tax_rate", inputs.price_tax_rate, ZERO, ONE, high_inclusive=False, kind="rate")
    number("marketplace_fee_rate", inputs.marketplace_fee_rate, kind="rate")
    number("payment_fee_rate", inputs.payment_fee_rate, kind="rate")
    number("insurance_rate", inputs.insurance_rate, kind="rate")
    number("duty_rate", inputs.duty_rate, kind="rate")
    number("advertising_rate", inputs.advertising_rate, kind="rate")
    number("fx_fee_rate", inputs.fx_fee_rate, ZERO, ONE, high_inclusive=False, kind="rate")
    if inputs.customs_value is not None:
        number("customs_value", inputs.customs_value)

    for enum_name, enum_type in (
        ("tax_accounted_by", TaxAccountedBy),
        ("fee_base", FeeBase),
    ):
        if not isinstance(getattr(inputs, enum_name), enum_type):
            bad(enum_name, f"must be a {enum_type.__name__}")
    if inputs.duty_payer not in DUTY_PAYERS or not isinstance(inputs.duty_payer, Payer):
        bad("duty_payer", "must be Payer.SELLER or Payer.BUYER")

    # ---- returns
    r = inputs.returns
    if not isinstance(r, Returns):
        bad("returns", "must be Returns")
    else:
        number("returns.rate", r.rate, ZERO, ONE, kind="rate")
        number("returns.refund_share", r.refund_share, ZERO, ONE, kind="rate")
        number("returns.fee_refund_share", r.fee_refund_share, ZERO, ONE, kind="rate")
        number("returns.return_shipping", r.return_shipping)
        number("returns.recovered_value", r.recovered_value)

    # ---- amounts
    home = inputs.resolved_home_currency
    selling = inputs.selling_currency
    uses_home_amounts = False
    for name in SELLING_ONLY_AMOUNTS + EITHER_CURRENCY_AMOUNTS:
        amount = getattr(inputs, name)
        if not isinstance(amount, Amount):
            bad(name, "must be an Amount")
            continue
        number(f"{name}.value", amount.value)
        if not isinstance(amount.currency, CostCurrency):
            bad(f"{name}.currency", "must be a CostCurrency")
        elif amount.currency is CostCurrency.HOME:
            if name in SELLING_ONLY_AMOUNTS:
                bad(f"{name}.currency", "must be the selling currency")
            elif home == selling:
                bad(f"{name}.currency", "the home currency is the selling currency; enter it as selling")
            elif inputs.lane is Lane.GB_GB:
                bad(f"{name}.currency", "UK costs are typed in GBP (section 13.1)")
            else:
                uses_home_amounts = uses_home_amounts or amount.value != 0
        if isinstance(amount.units, bool) or not isinstance(amount.units, int) or amount.units < 1:
            bad(f"{name}.units", "must be a whole number of at least 1")

    # ---- lane rules
    if home not in LANE_HOME_CURRENCIES[inputs.lane]:
        bad("home_currency", f"{home} is not available for {inputs.lane.value}")
    if inputs.lane is Lane.IN_US:
        if _is_decimal(inputs.price_tax_rate) and inputs.price_tax_rate != 0:
            bad("price_tax_rate", "US prices are typed without tax (T-A1)")
        needs_customs = (
            (_is_decimal(inputs.duty_rate) and inputs.duty_rate > 0)
            or (_is_decimal(inputs.insurance_rate) and inputs.insurance_rate > 0)
        )
        if needs_customs and inputs.customs_value is None:
            bad("customs_value", "a typed customs value is needed for duty or insurance on it")
    else:
        if inputs.customs_value is not None:
            bad("customs_value", "no import into the UK in this lane")
        if _is_decimal(inputs.duty_rate) and inputs.duty_rate != 0:
            bad("duty_rate", "no import duty in this lane")
        if _is_decimal(inputs.insurance_rate) and inputs.insurance_rate != 0:
            bad("insurance_rate", "no customs value in this lane")

    # ---- exchange rate and FX fee
    converting = home != selling
    fx = inputs.fx
    if fx is not None and not isinstance(fx, ExchangeRate):
        bad("fx", "must be an ExchangeRate")
        fx = None
    if fx is not None:
        if number("fx.rate", fx.rate, kind="fx") and fx.rate <= 0:
            bad("fx.rate", "must be greater than zero")
        if not isinstance(fx.quote, Quote):
            bad("fx.quote", "must be a Quote")
        if not isinstance(fx.includes_provider_margin, bool):
            bad("fx.includes_provider_margin", "must be true or false")
        if fx.entered_on is not None and type(fx.entered_on) is not date:
            bad("fx.entered_on", "must be a date")
    if (converting or uses_home_amounts) and fx is None:
        bad("fx", f"an exchange rate between {selling} and {home} is needed")
    if not converting and fx is not None:
        bad("fx", "no rate is used when the home currency is the selling currency")
    if _is_decimal(inputs.fx_fee_rate) and inputs.fx_fee_rate > 0:
        if not converting:
            bad("fx_fee_rate", "no FX fee: the payout is not converted")
        elif fx is not None and fx.includes_provider_margin is True:
            bad(
                "fx_fee_rate",
                "the rate already includes the provider's margin; an FX fee would count it twice",
                Code.FX_FEE_DOUBLE_COUNTED,
            )

    if problems:
        raise CostModelInputError(tuple(problems))

    # ---- checks that need valid numbers and a valid rate
    # The recovered value is ignored when nothing is returned (return rate 0).
    if inputs.returns.rate == 0:
        return
    with localcontext(make_context()):
        product_per_unit = to_selling(inputs, inputs.product_cost)
    if inputs.returns.recovered_value > product_per_unit:
        raise CostModelInputError((Problem(
            Code.INVALID_INPUT,
            "returns.recovered_value",
            "must not exceed the converted product cost",
        ),))


def to_selling(inputs: CostModelInputs, amount: Amount) -> Decimal:
    """Per-unit value of ``amount`` in the selling currency (step 1)."""
    value = amount.value
    if amount.currency is CostCurrency.HOME:
        assert inputs.fx is not None
        if inputs.fx.quote is Quote.SOURCE_PER_TARGET:
            value = value / inputs.fx.rate
        else:
            value = value * inputs.fx.rate
    return value / amount.units


def input_field_names() -> tuple[str, ...]:
    return tuple(f.name for f in fields(CostModelInputs))
