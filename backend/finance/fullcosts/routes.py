"""POST /api/v1/cost-model/evaluate (registered only while the switch is on)."""

from fastapi import APIRouter, HTTPException

from .explain import build_response
from .schemas import FullCostsRequest, FullCostsResponse
from .service import FullCostsInputError, evaluate_full_costs

router = APIRouter(prefix="/api/v1/cost-model", tags=["cost-model"])


@router.post("/evaluate", response_model=FullCostsResponse, response_model_by_alias=True)
def evaluate_cost_model(request: FullCostsRequest) -> FullCostsResponse:
    """The real profit of one unit after every cost, next to the quick estimate.

    Inputs only: nothing is stored. Invalid input is a 422 in the same
    {"detail": [{type, loc, msg}]} shape as the Studio endpoints.
    """
    try:
        costs = evaluate_full_costs(request)
    except FullCostsInputError as exc:
        raise HTTPException(
            status_code=422,
            detail=[
                {"type": "value_error", "loc": ["body", p.field] if p.field else ["body"], "msg": p.message}
                for p in exc.problems
            ],
        ) from exc
    return build_response(request, costs)
