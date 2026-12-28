"""One row of a bulk check.

THE RESULT
----------
``FullCostsRequest`` -> ``evaluate_full_costs`` -> ``build_response``: the exact
calls of the single route, so the figures cannot differ from it.

THE RISK TEST
-------------
The same evaluator, on the same inputs, with two changes:

    freight +50%                  the freight typed (India), or the fulfilment
                                  typed (UK, where there is no freight field and
                                  fulfilment is the delivery cost)
    selling currency 5% weaker    only when a rate is used; skipped otherwise

It matches the Market Legends stress test (finance/legends/adapter.py).

THE LABEL
---------
    loses_money   a loss now
    healthy       a profit now and in the risk test
    at_risk       everything in between: no loss now, but no profit in the test.
                  A product that exactly breaks even is therefore at risk.

Labels follow the evaluator's status, which looks at the unrounded profit.
"""

from __future__ import annotations

import logging
from dataclasses import replace
from datetime import datetime
from decimal import Decimal, localcontext
from typing import Any

from pydantic import ValidationError

from ...calc.costmodel import Amount, CostModelInputError, CostModelInputs, CostModelResult, Lane, Quote, evaluate, expected_profit_at
from ...calc.costmodel.vocab import ResultStatus
from ...calc.money import FX_RATE_MAX_FRACTION_DIGITS, FX_RATE_MAX_TOTAL_DIGITS, make_context, round_amount, to_plain_string
from ..explain import build_response, plain
from ..schemas import FullCostsRequest, SellingMethod
from ..service import FullCostsInputError, evaluate_full_costs, run_date_for
from .schemas import BulkRow, BulkRowOut, Risk, RiskTest, RowError, RowResult

FREIGHT_INCREASE_PERCENT = 50
CURRENCY_WEAKEN_PERCENT = 5

NOT_CALCULATED = "This row could not be calculated. Check it for very large or very small numbers, or change a figure slightly."

logger = logging.getLogger(__name__)


def _dearer(amount: Amount) -> Amount:
    """+50% without adding decimals: three times the amount, over twice the units."""
    return replace(amount, value=amount.value * 3, units=amount.units * 2)


def _weaker(rate: Decimal, quote: Quote) -> Decimal:
    """The rate once the selling currency has lost 5%, within the rate grammar."""
    kept = 1 - Decimal(CURRENCY_WEAKEN_PERCENT) / 100
    moved = rate * kept if quote is Quote.SOURCE_PER_TARGET else rate / kept
    places = min(FX_RATE_MAX_FRACTION_DIGITS, FX_RATE_MAX_TOTAL_DIGITS - 1 - moved.adjusted())
    if -moved.as_tuple().exponent > places:
        moved = moved.quantize(Decimal(1).scaleb(-places))
    return moved


def stressed_inputs(inputs: CostModelInputs) -> CostModelInputs:
    with localcontext(make_context()):
        delivery = "freight" if inputs.lane is Lane.IN_US else "fulfilment"
        changes: dict[str, Any] = {delivery: _dearer(getattr(inputs, delivery))}
        if inputs.fx is not None:
            changes["fx"] = replace(inputs.fx, rate=_weaker(inputs.fx.rate, inputs.fx.quote))
        return replace(inputs, **changes)


def _test(inputs: CostModelInputs, run_date: Any) -> tuple[Decimal, ResultStatus, str | None]:
    """Profit per unit in the risk test, its status and its note."""
    try:
        tested = evaluate(inputs, run_date=run_date)
        return tested.display.expected_profit, tested.status, tested.status_note
    except ArithmeticError:
        # When the selling-currency terms cancel out exactly, the evaluator
        # cannot show a break-even RATE and gives up on the whole result. The
        # test does not need that rate, and the evaluator can give the profit
        # alone. What is left is then minus the home-currency costs: a loss.
        profit = round_amount(expected_profit_at(inputs, inputs.price), 2)
        if profit >= 0:
            raise
        return profit, ResultStatus.LOSS, None


def _risk(now: ResultStatus, tested: ResultStatus) -> Risk:
    if now is ResultStatus.LOSS:
        return "loses_money"
    both = now is ResultStatus.PROFITABLE and tested is ResultStatus.PROFITABLE
    return "healthy" if both else "at_risk"


def _validation_errors(exc: ValidationError) -> list[RowError]:
    errors = []
    for item in exc.errors(include_url=False, include_context=False, include_input=False):
        message = item["msg"].removeprefix("Value error, ").replace("Input should be ", "Must be ", 1)
        if item["type"] == "missing":
            message = "Required"
        elif item["type"] == "extra_forbidden":
            message = "Not a known field"
        errors.append(RowError(field=str(item["loc"][0])[:60] if item["loc"] else "", message=message))
    return errors


def check_row(method: SellingMethod, row: BulkRow, now: datetime) -> BulkRowOut:
    try:
        request = FullCostsRequest.model_validate({**row.values, "sellingMethod": method})
        costs = evaluate_full_costs(request, now)
        shown = build_response(request, costs).result
    except ValidationError as exc:
        return BulkRowOut(row=row.row, errors=_validation_errors(exc))
    except FullCostsInputError as exc:
        return BulkRowOut(row=row.row, errors=[RowError(field=p.field, message=p.message) for p in exc.problems])
    except (ValueError, ArithmeticError, RuntimeError) as exc:
        # The single route answers 500 here. In a batch, only this row fails.
        logger.warning("bulk check: a row could not be calculated (%s)", type(exc).__name__)
        return BulkRowOut(row=row.row, errors=[RowError(field="", message=NOT_CALCULATED)])

    inputs = stressed_inputs(costs.inputs)
    try:
        tested_profit, tested_status, tested_note = _test(inputs, run_date_for(request.rate_entered_on, now))
    except (CostModelInputError, ArithmeticError):
        return BulkRowOut(row=row.row, errors=[RowError(field="", message="Too large for the risk test. Check the figures.")])

    delivery = inputs.freight if inputs.lane is Lane.IN_US else inputs.fulfilment
    with localcontext(make_context()):
        delivery_shown = delivery.value / delivery.units
    return BulkRowOut(
        row=row.row,
        risk=_risk(costs.result.status, tested_status),
        result=RowResult(
            profit=shown.profit,
            status=shown.status,
            status_note=shown.status_note,
            margin_percent=shown.margin_percent,
            break_even_price=shown.break_even_price.price,
        ),
        risk_test=RiskTest(
            freight=plain(delivery_shown),
            exchange_rate=plain(inputs.fx.rate) if inputs.fx else None,
            profit=to_plain_string(tested_profit),
            status=tested_status.value,
            status_note=tested_note,
        ),
    )
