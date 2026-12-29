"""Request and response models of the fee presets. Numbers are decimal strings, as in Full costs."""

from __future__ import annotations

from datetime import date
from typing import Literal

from ...calc.costmodel import FeeBase
from ..schemas import FullCostsRequest, Money, Percent, Rate, SellingMethod, Units, _Model

OffsiteAds = Literal["none", "15", "12"]


class EtsyFeesRequest(_Model):
    selling_method: SellingMethod
    offsite_ads: OffsiteAds = "none"
    #: Blank: a tax ID is on file with Etsy, so no tax is added to the fees.
    tax_on_fees_percent: Percent | None = None
    #: INR per 1 USD, as typed. India only.
    exchange_rate: Rate | None = None
    units_per_order: Units | None = None
    #: Needed only to work out the Offsite Ads cap.
    price: Money | None = None


class FeeField(_Model):
    value: str | None  # None: it cannot be worked out, and ``detail`` says why
    detail: str


class EtsyFees(_Model):
    marketplace_fee_percent: FeeField
    marketplace_fee_per_order: FeeField
    payment_fee_percent: FeeField
    payment_fee_per_order: FeeField


class SourceOut(_Model):
    title: str
    url: str
    page_date: date | None


class EtsyFeesResponse(_Model):
    selling_method: SellingMethod
    country: Literal["IN", "GB"]
    fees: EtsyFees
    fee_base: FeeBase  # what Etsy charges its percentages on
    #: A missing reference rate, not a missing input: asking again later may help.
    rate_unavailable: bool
    warnings: list[str]
    checked_on: date
    check_is_old: bool
    sources: list[SourceOut]


class OffsiteAdRequest(_Model):
    #: What the screen calculates now. With ``offsite_ads`` "none" its marketplace fee holds
    #: no ad fee; otherwise it is the one Etsy's fees filled in.
    costs: FullCostsRequest
    offsite_ads: OffsiteAds = "none"
    tax_on_fees_percent: Percent | None = None


class OffsiteAdResponse(_Model):
    """``profit`` is only for "none": what the same sale earns when it came from an ad."""

    ad_percent: str
    selling_currency: str
    profit: str | None
    status: Literal["PROFITABLE", "BREAK_EVEN", "LOSS"] | None
    notes: list[str]
