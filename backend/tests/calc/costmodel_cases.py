"""The ten worked examples of docs/COST-MODEL.md section 14, as inputs and
expected results. Shared by the cost model tests; not collected itself."""

from __future__ import annotations

from dataclasses import dataclass, replace
from decimal import Decimal as D

from finance.calc.costlines.vocab import Payer
from finance.calc.costmodel import (
    Amount,
    CostCurrency,
    CostModelInputs,
    ExchangeRate,
    Lane,
    Returns,
    TaxAccountedBy,
)

HOME = CostCurrency.HOME

EX1 = CostModelInputs(
    lane=Lane.IN_US,
    price=D("100.00"),
    product_cost=Amount(D("1680"), HOME),
    freight=Amount(D("672"), HOME),
    marketplace_fee_rate=D("0.12"),
    fx=ExchangeRate(D("84")),
    fx_fee_rate=D("0.02"),
    duty_payer=Payer.BUYER,
)
EX2 = replace(EX1, duty_payer=Payer.SELLER, customs_value=D("80.00"), duty_rate=D("0.10"))
EX3 = CostModelInputs(
    lane=Lane.GB_GB,
    price=D("120.00"),
    price_tax_rate=D("0.20"),
    product_cost=Amount(D("40.00")),
    fulfilment=Amount(D("8.00")),
    marketplace_fee_rate=D("0.10"),
)
EX4 = replace(
    EX3, returns=Returns(rate=D("0.05"), return_shipping=D("8.00"), recovered_value=D("20.00"))
)
EX5 = CostModelInputs(
    lane=Lane.IN_US,
    price=D("36.00"),
    product_cost=Amount(D("1400"), HOME),
    other_costs=Amount(D("100"), HOME),
    freight=Amount(D("6.00")),
    marketplace_fee_rate=D("0.12"),
    payment_fee_rate=D("0.029"),
    fx=ExchangeRate(D("84")),
)
EX6 = replace(EX1, price=D("30.00"))
EX7 = replace(EX3, order_fee=Amount(D("1.50"), units=3))
EX8 = replace(
    EX1, fx=ExchangeRate(D("82.32"), includes_provider_margin=True), fx_fee_rate=D("0")
)
EX9 = replace(EX3, tax_accounted_by=TaxAccountedBy.MARKETPLACE)
EX10 = replace(EX9, home_currency="INR", fx=ExchangeRate(D("110")), fx_fee_rate=D("0.02"))


@dataclass(frozen=True)
class Expected:
    profit: D  # displayed expected profit
    margin: D  # displayed margin on the price without tax
    margin_with_tax: D
    payout: D
    break_even: D  # shown: x* rounded up to the next cent
    break_even_exact: D  # x* to 10 decimals
    break_even_rate: D | None = None  # 4 decimals
    cushion: D | None = None  # 2 decimals
    home_profit: D | None = None


EXAMPLES: dict[str, tuple[CostModelInputs, Expected]] = {
    "1 IN-US DAP": (EX1, Expected(
        D("58.24"), D("58.24"), D("58.24"), D("88.00"), D("32.47"), D("32.4675324675"),
        D("27.2727"), D("67.53"), D("4892.16"))),
    "2 IN-US DDP": (EX2, Expected(
        D("50.24"), D("50.24"), D("50.24"), D("88.00"), D("41.75"), D("41.7439703154"),
        D("30.0613"), D("64.21"), D("4220.16"))),
    "3 UK seller VAT": (EX3, Expected(
        D("40.00"), D("40.00"), D("33.33"), D("108.00"), D("65.46"), D("65.4545454545"))),
    "4 UK 5% returns": (EX4, Expected(
        D("36.20"), D("36.20"), D("30.17"), D("108.00"), D("68.04"), D("68.0382775120"))),
    "5 no new costs": (EX5, Expected(
        D("6.78"), D("18.83"), D("18.83"), D("30.64"), D("28.04"), D("28.0342454255"),
        D("60.8865"), D("27.52"), D("569.42"))),
    "6 loss": (EX6, Expected(
        D("-2.13"), D("-7.09"), D("-7.09"), D("26.40"), D("32.47"), D("32.4675324675"),
        D("90.9091"), D("-8.23"), D("-178.75"))),
    "7 order fee 3 units": (EX7, Expected(
        D("39.50"), D("39.50"), D("32.92"), D("107.50"), D("66.14"), D("66.1363636364"))),
    "8 all-in rate": (EX8, Expected(
        D("59.43"), D("59.43"), D("59.43"), D("88.00"), D("32.47"), D("32.4675324675"),
        D("26.7273"), D("67.53"), D("4892.16"))),
    "9 UK marketplace VAT": (EX9, Expected(
        D("40.00"), D("40.00"), D("33.33"), D("88.00"), D("65.46"), D("65.4545454545"))),
    "10 UK payout to INR": (EX10, Expected(
        D("38.24"), D("38.24"), D("31.87"), D("88.00"), D("66.80"), D("66.7903525046"),
        home_profit=D("4206.40"))),
}
