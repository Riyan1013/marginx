"""Etsy's fees as the four fee fields of Full costs, and the Offsite Ads cap.

No profit is calculated here: that is always ``evaluate``.

THE FOUR FIELDS (selling currency: USD from India, GBP in the UK)
----------------------------------------------------------------
    marketplace fee %          transaction + regulatory fee, + Offsite Ads if chosen
    marketplace fee per order  the 0.20 USD listing fee x units per order
                               (Etsy charges it again for every unit sold)
    payment fee %              payment processing
    payment fee per order      25 INR or 0.20 GBP

Tax on Etsy's fees, when typed, raises all of them.

CURRENCIES
----------
25 INR becomes USD at the exchange rate the seller typed. 0.20 USD becomes GBP at
the latest reference rate. Without a rate the field stays empty: never a guess.

THE OFFSITE ADS CAP
-------------------
At most 100 USD per order. The evaluator knows no cap, so above it the ad fee is
passed as the percentage that gives exactly the capped amount at this price. That
makes the profit right, and the break-even price wrong, because at another price
the percentage would differ. ``offsite_ad`` says so, with the right price when the
cap does not reach it.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date, datetime, timezone
from decimal import Decimal, localcontext
from typing import Literal

from ...calc.costmodel import BreakEvenPriceKind, CostModelInputs, CostModelResult, FeeBase, evaluate
from ...calc.money import make_context, round_amount, to_plain_string
from ..explain import money, plain
from ..schemas import SellingMethod
from ..service import evaluate_full_costs, run_date_for
from ...rates import service as rates
from .data import ETSY, FeeData
from .schemas import (
    EtsyFees,
    EtsyFeesRequest,
    EtsyFeesResponse,
    FeeField,
    OffsiteAdRequest,
    OffsiteAdResponse,
    SourceOut,
)

FORM_PLACES = 6  # what a fee field keeps
RATE_PLACES = 16  # what the evaluator keeps
ADS = {"15": "offsite_ads_standard", "12": "offsite_ads_reduced"}

UK_MARKETPLACE_VAT = (
    "Etsy does not handle the VAT on a sale from a UK seller to a UK customer: you receive it and pay it to the "
    "tax office. Choose “UK stock to UK customer, seller handles VAT” for Etsy."
)
FEE_BASE_CHANGED = (
    "Your percentage fees are set to the price without VAT, so this result counts less than Etsy takes, for its ads "
    "too. Etsy charges on the price with VAT: change it under More costs."
)
AD_FEE_ON_RETURNS = (
    "This treats the ad fee on a returned order like your other percentage fees. "
    "Etsy's pages we checked do not say whether it is given back."
)


def _day(value: date) -> str:
    return f"{value.day} {value:%b %Y}"


@dataclass(frozen=True)
class UsdRate:
    """USD per 1 unit of the selling currency."""

    rate: Decimal
    text: str  # "at 1 GBP = 1.25 USD, the reference rate for 28 Dec 2026"; "" for USD itself


def _usd_rate(country: Literal["IN", "GB"]) -> UsdRate | None:
    if country == "IN":
        return UsdRate(Decimal(1), "")
    try:
        latest = rates.BOOK.latest("GBP", "USD")
    except rates.RateUnavailableError:
        return None
    text = f"at 1 GBP = {plain(latest.rate)} USD, the reference rate for {_day(latest.rate_date)}"
    if latest.last_good:
        text += " (a newer one could not be loaded)"
    return UsdRate(latest.rate, text)


def _figure(name: str, data: FeeData) -> Decimal:
    return data.figures[name].value


def _tax_factor(percent: Decimal | None) -> Decimal:
    return 1 + (percent or Decimal(0)) / 100


def _own_percent(country: str, data: FeeData) -> Decimal:
    """Etsy's percentage on every sale, before any ad fee and tax."""
    return _figure("transaction_fee", data) + _figure(f"regulatory_fee_{country.lower()}", data)


@dataclass(frozen=True)
class AdFee:
    """The ad fee of one order, as a percentage of what the buyer pays."""

    percent: Decimal
    capped: bool
    cap: Decimal | None  # in the selling currency; None without an exchange rate


def _ad_fee(ads: str, order_total: Decimal | None, usd: UsdRate | None, data: FeeData) -> AdFee:
    percent = _figure(ADS[ads], data)
    cap = None if usd is None else _figure("offsite_ads_cap", data) / usd.rate
    if cap is None or not order_total or order_total * percent / 100 <= cap:
        return AdFee(percent, False, cap)
    return AdFee(cap / order_total * 100, True, cap)


def _cap_text(data: FeeData) -> str:
    return f"{plain(_figure('offsite_ads_cap', data))} USD per order"


def _short(percent: Decimal) -> str:
    return plain(round_amount(percent, 2))


def etsy_fees(request: EtsyFeesRequest, today: date | None = None, data: FeeData = ETSY) -> EtsyFeesResponse:
    country: Literal["IN", "GB"] = "IN" if request.selling_method.is_india else "GB"
    code = country.lower()
    units = request.units_per_order or 1
    usd = _usd_rate(country)

    with localcontext(make_context()):
        tax = _tax_factor(request.tax_on_fees_percent)
        taxed = f", with {plain(request.tax_on_fees_percent)}% tax" if request.tax_on_fees_percent else ""

        def filled(value: Decimal, detail: str) -> FeeField:
            shown = round_amount(value * tax, FORM_PLACES)
            return FeeField(value=plain(shown), detail=f"{detail}{taxed}.")

        # ---- marketplace fee %
        transaction, regulatory = _figure("transaction_fee", data), _figure(f"regulatory_fee_{code}", data)
        percent = _own_percent(country, data)
        detail = f"{plain(transaction)}% transaction fee + {plain(regulatory)}% regulatory fee"
        if request.offsite_ads != "none":
            total = None if request.price is None else request.price * units
            ad = _ad_fee(request.offsite_ads, total, usd, data)
            percent += ad.percent
            detail += (
                f" + about {_short(ad.percent)}% Offsite Ads ({request.offsite_ads}%, held at {_cap_text(data)})"
                if ad.capped else f" + {request.offsite_ads}% Offsite Ads"
            )
        marketplace_percent = filled(percent, detail)

        # ---- listing fee, per unit sold
        listing = _figure("listing_fee", data)
        fee_text = f"{plain_money(listing)} USD listing fee" + (f" × {units} units" if units > 1 else "")
        if usd is None:
            marketplace_order = FeeField(value=None, detail=(
                f"Type Etsy's {fee_text}{taxed} in GBP. There is no USD rate right now, and MarginX does not guess one."))
        else:
            marketplace_order = filled(listing * units / usd.rate, f"{fee_text}{' ' + usd.text if usd.text else ''}")

        # ---- payment processing
        pay_percent, pay_fixed = _figure(f"payment_percent_{code}", data), data.figures[f"payment_fixed_{code}"]
        fixed_text = f"{plain_money(pay_fixed.value)} {pay_fixed.unit}"
        payment_percent = filled(pay_percent, f"Etsy Payments takes {plain(pay_percent)}% + {fixed_text} per order")
        if country == "IN":
            payment_percent.detail += (
                f" Another Etsy page shows {plain(_figure('payment_percent_in_other_page', data))}% + "
                f"{plain_money(_figure('payment_fixed_in_other_page', data))} INR, so check your own Etsy account."
            )
            if request.exchange_rate is None:
                payment_order = FeeField(value=None, detail=f"Enter the exchange rate, and {fixed_text} is converted to USD here.")
            else:
                payment_order = filled(
                    pay_fixed.value / request.exchange_rate,
                    f"{fixed_text} at your exchange rate of {plain(request.exchange_rate)}")
        else:
            payment_order = filled(pay_fixed.value, f"{fixed_text} for each order")

    checked_on = data.oldest_check()
    today = today or datetime.now(timezone.utc).date()
    age = (today - checked_on).days
    old = age > data.warn_after_days
    warnings = []
    if old:
        warnings.append(
            f"We last checked these fees {age} days ago, on {_day(checked_on)}. "
            "Etsy may have changed them since, so compare them with your own Etsy account.")
    if request.selling_method is SellingMethod.GB_GB_MARKETPLACE_VAT:
        warnings.append(UK_MARKETPLACE_VAT)

    entries = [f for f in data.figures.values() if country in f.countries]
    used = {entry.source for entry in entries} | {data.rules["no_tax_on_fees_with_tax_id"].source}
    if country == "GB":
        used.add(data.rules["uk_seller_accounts_for_vat"].source)
    return EtsyFeesResponse(
        selling_method=request.selling_method,
        country=country,
        fees=EtsyFees(
            marketplace_fee_percent=marketplace_percent,
            marketplace_fee_per_order=marketplace_order,
            payment_fee_percent=payment_percent,
            payment_fee_per_order=payment_order,
        ),
        fee_base=FeeBase.PRICE_WITH_TAX,
        rate_unavailable=usd is None,
        warnings=warnings,
        checked_on=checked_on,
        check_is_old=old,
        sources=[SourceOut(**s.model_dump()) for name, s in data.sources.items() if name in used],
    )


def plain_money(value: Decimal) -> str:
    """"0.20", "25": two decimals only when there are any."""
    text = plain(value)
    return f"{value:.2f}" if "." in text else text


def offsite_ad(request: OffsiteAdRequest, now: datetime | None = None, data: FeeData = ETSY) -> OffsiteAdResponse:
    """"none": the same sale, had it come from an ad at 15%. Otherwise: whether the
    break-even price on the screen holds, now that the ad fee has a cap."""
    costs = evaluate_full_costs(request.costs, now)
    inputs, selling = costs.inputs, costs.result.selling_currency
    country: Literal["IN", "GB"] = "IN" if request.costs.selling_method.is_india else "GB"
    units = inputs.order_fee.units
    ads = "15" if request.offsite_ads == "none" else request.offsite_ads
    usd = _usd_rate(country)

    with localcontext(make_context()):
        tax = _tax_factor(request.tax_on_fees_percent)
        # Etsy charges on what the buyer pays. Fees set to the price without VAT need more percent for the same amount.
        # It matters only for an ad fee added here: a filled-in one is used as the result uses it.
        base = 1 + inputs.price_tax_rate if inputs.fee_base is FeeBase.PRICE_WITHOUT_TAX else Decimal(1)
        ad = _ad_fee(ads, inputs.price * units, usd, data)

        def with_marketplace_percent(rate: Decimal) -> CostModelResult:
            changed: CostModelInputs = replace(inputs, marketplace_fee_rate=round_amount(rate, RATE_PLACES))
            return evaluate(changed, run_date=run_date_for(request.costs.rate_entered_on, now))

        notes = []
        if ad.cap is None:
            notes.append(
                f"Etsy takes at most {_cap_text(data)} for an ad. There is no USD rate right now to check that, "
                "so on a large order your profit can be higher than shown"
                + (", and the break-even price can be wrong." if request.offsite_ads != "none" else "."))

        if request.offsite_ads == "none":
            result = with_marketplace_percent(inputs.marketplace_fee_rate + ad.percent / 100 * tax * base)
            if ad.capped:
                notes.append(f"Etsy's cap applies: {_cap_text(data)}, not {ads}%.")
        elif inputs.fee_base is FeeBase.PRICE_WITHOUT_TAX and inputs.price_tax_rate > 0:
            result = None
            notes = [FEE_BASE_CHANGED]
        else:
            result = None
            notes += _break_even_notes(
                costs.result, with_marketplace_percent((_own_percent(country, data) + _figure(ADS[ads], data)) / 100 * tax),
                ad, _figure(ADS[ads], data), units, selling, data)
        if inputs.returns.rate > 0:
            notes.append(AD_FEE_ON_RETURNS)

    return OffsiteAdResponse(
        ad_percent=ads,
        selling_currency=selling,
        profit=to_plain_string(result.display.expected_profit) if result else None,
        status=result.status.value if result else None,
        notes=notes,
    )


def _break_even_notes(shown: CostModelResult, uncapped: CostModelResult, ad: AdFee, percent: Decimal,
                      units: int, selling: str, data: FeeData) -> list[str]:
    """``uncapped``: the same product with the full ad percentage at every price. Its break-even
    price is the real one as long as the cap does not start below it."""
    if ad.cap is None:
        return []
    cap_starts = ad.cap / (percent / 100) / units  # price per unit
    price = uncapped.break_even_price
    if price.kind is BreakEvenPriceKind.PRICE and price.price is not None and price.price <= cap_starts:
        if not ad.capped or price.price == shown.break_even_price.price:
            return []
        return [
            f"Etsy's cap of {_cap_text(data)} applies at this price, and the profit counts it. The break-even price "
            f"with Etsy's fees is {money(price.price, selling)}: the one in your result takes the capped percentage "
            "at every price, which is too low."
        ]
    if not ad.capped and shown.break_even_price.kind is BreakEvenPriceKind.IMPOSSIBLE:
        return [
            f"Etsy takes at most {_cap_text(data)} for an ad, which starts at a price of "
            f"{money(round_amount(cap_starts, 2), selling)}. Above that, your result cannot tell whether a price breaks even."
        ]
    return [
        f"The break-even price is not reliable here. Etsy takes at most {_cap_text(data)} for an ad, which starts at a "
        f"price of {money(round_amount(cap_starts, 2), selling)}, and the break-even price does not count that."
    ]
