"""HTTP surface for Market Legends."""

from fastapi import APIRouter, HTTPException

from ..engine import InvalidUnitEconomicsInputError, NonFiniteOutputError
from ..studio.service import InvalidStudioInputError
from .adapter import forge
from .schemas import ForgeRequest, ForgeResponse, to_response

router = APIRouter(prefix="/api/v1/legends", tags=["market-legends"])


@router.post("/forge", response_model=ForgeResponse, response_model_by_alias=True)
def forge_card(request: ForgeRequest) -> ForgeResponse:
    """Forge one card from product inputs.

    The server runs the engine (base and stress case) and applies the rarity
    rules itself; the request cannot carry results. Engine-level rejections
    become a 422 in the same {"detail": [{type, loc, msg}]} shape as
    request-validation errors, like Studio.
    """
    try:
        forged = forge(request.to_forge_input())
    except (InvalidStudioInputError, InvalidUnitEconomicsInputError, NonFiniteOutputError) as exc:
        raise HTTPException(
            status_code=422,
            detail=[{"type": "engine_error", "loc": ["body"], "msg": str(exc)}],
        ) from exc
    return to_response(request, forged)
