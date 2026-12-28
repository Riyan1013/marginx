"""Vocabulary for cost model 2.0 (docs/COST-MODEL.md).

Constants, enums and codes only. The category table extends Cost-Line Schema
1.0 with the two approved additions A-1 (``advertising``) and A-2
(``returns``) without changing the approved ``costlines`` package (section
3.2). ``import_tax`` is never created in 2.0 (section 7.4).
"""

from __future__ import annotations

from decimal import Decimal
from enum import StrEnum
from types import MappingProxyType
from typing import Mapping

from ..costlines.vocab import CATEGORY_OWNER, Owner, Payer

# ------------------------------------------------------------ feature switch
#: While False, the Full costs route is not registered (finance/fullcosts). A
#: code constant, not an environment variable (decision in revision 2, section
#: 15.1). The frontend switch is in lib/costmodel/config.ts.
COST_MODEL_ENABLED: bool = True

# ------------------------------------------------------------------ versions
CALCULATION_VERSION = "cost-model-2.0"
LEGACY_CALCULATION_VERSION = "legacy-1.0"
RATE_SOURCE_TYPED = "typed"

#: A typed rate warns when the run date is more than this many days after
#: the date it was entered (amendment CM-2).
RATE_WARNING_AFTER_DAYS = 5

# ---------------------------------------------------------------- categories
ADDED_CATEGORY_OWNER: Mapping[str, Owner] = MappingProxyType({
    "advertising": Owner.SCENARIO_INPUTS,  # A-1
    "returns": Owner.SCENARIO_INPUTS,  # A-2
})

#: Schema 1.0 categories plus the 2.0 additions.
CATEGORIES: Mapping[str, Owner] = MappingProxyType(
    {**CATEGORY_OWNER, **ADDED_CATEGORY_OWNER}
)

#: Categories that exist in schema 1.0 but are never created by 2.0.
NOT_CREATED_IN_2_0 = frozenset({"import_tax"})


class Lane(StrEnum):
    """The two trade lanes of section 1."""

    IN_US = "IN_US"  # scope A: India -> USA, priced in USD without tax
    GB_GB = "GB_GB"  # scope B: UK stock -> UK customer, priced in GBP with VAT


LANE_SELLING_CURRENCY: Mapping[Lane, str] = MappingProxyType({
    Lane.IN_US: "USD",
    Lane.GB_GB: "GBP",
})

LANE_DEFAULT_HOME_CURRENCY: Mapping[Lane, str] = MappingProxyType({
    Lane.IN_US: "INR",
    Lane.GB_GB: "GBP",
})

#: Home currencies a lane accepts (section 1; scope B may convert the payout).
LANE_HOME_CURRENCIES: Mapping[Lane, frozenset[str]] = MappingProxyType({
    Lane.IN_US: frozenset({"INR"}),
    Lane.GB_GB: frozenset({"GBP", "INR", "USD", "EUR"}),
})

#: Minor units of every currency 2.0 can show. No reference data is needed.
MINOR_UNITS: Mapping[str, int] = MappingProxyType({
    "USD": 2,
    "GBP": 2,
    "INR": 2,
    "EUR": 2,
})


class Quote(StrEnum):
    """How the typed rate is quoted, as in today's Studio."""

    SOURCE_PER_TARGET = "source_per_target"  # home units per selling unit, e.g. 84 INR per USD
    TARGET_PER_SOURCE = "target_per_source"  # selling units per home unit


class CostCurrency(StrEnum):
    """Which currency a typed amount is in."""

    SELLING = "selling"
    HOME = "home"


class TaxAccountedBy(StrEnum):
    """Who accounts for the tax included in the price (A-4)."""

    SELLER = "seller"
    MARKETPLACE = "marketplace"


class FeeBase(StrEnum):
    """What percentage fees are charged on (A-6)."""

    PRICE_WITH_TAX = "price_with_tax"
    PRICE_WITHOUT_TAX = "price_without_tax"


class Code(StrEnum):
    """Error and warning codes of 2.0 (A-9). They join the error registry at M2."""

    INVALID_INPUT = "INVALID_INPUT"
    FX_FEE_DOUBLE_COUNTED = "FX_FEE_DOUBLE_COUNTED"
    RETURNS_IMPROVE_PROFIT = "RETURNS_IMPROVE_PROFIT"
    RATE_ENTERED_OVER_5_DAYS_AGO = "RATE_ENTERED_OVER_5_DAYS_AGO"


class ResultStatus(StrEnum):
    PROFITABLE = "PROFITABLE"
    BREAK_EVEN = "BREAK_EVEN"
    LOSS = "LOSS"


class BreakEvenPriceKind(StrEnum):
    PRICE = "price"
    IMPOSSIBLE = "impossible"


class BreakEvenRateKind(StrEnum):
    RATE = "rate"
    NOT_APPLICABLE = "not_applicable"
    UNREACHABLE = "unreachable"


#: Payers a duty line may have (docs/COST-MODEL.md section 4).
DUTY_PAYERS = frozenset({Payer.SELLER, Payer.BUYER})

ROUNDED_FOR_DISPLAY_NOTE = "Figures rounded for display"

#: Status tolerance, for calculation residue only. Arithmetic runs at 60
#: significant digits, so a profit that is truly zero can come out as a few
#: units in the 60th digit: 1E-60 when three one-third conversions are added.
#: Even a profit of 10^12 leaves residue below 1e-47. Any real result is
#: millions of times larger than 1e-40 (the smallest typed amount is 1e-6),
#: so only residue is treated as zero. It is not a cent, and not today's
#: 1e-9 x price: those would hide real losses. The break-even rate uses it too,
#: for the terms that do not depend on the rate.
STATUS_ZERO_TOLERANCE = Decimal("1e-40")

LOSS_UNDER_A_CENT = "Loss of less than 0.01"
PROFIT_UNDER_A_CENT = "Profit of less than 0.01"
RATE_WARNING_TEXT = (
    "This rate was entered more than 5 days ago. Check it is still current."
)
