"""POST /api/v1/fee-presets/etsy and /etsy/offsite-ad (registered only while Full costs is on)."""

from fastapi import APIRouter, HTTPException

from ..service import FullCostsInputError
from .schemas import EtsyFeesRequest, EtsyFeesResponse, OffsiteAdRequest, OffsiteAdResponse
from .service import etsy_fees, offsite_ad

router = APIRouter(prefix="/api/v1/fee-presets", tags=["fee-presets"])


@router.post("/etsy", response_model=EtsyFeesResponse, response_model_by_alias=True)
def read_etsy_fees(request: EtsyFeesRequest) -> EtsyFeesResponse:
    """Etsy's published fees as the four fee fields of Full costs. Nothing is stored."""
    return etsy_fees(request)


@router.post("/etsy/offsite-ad", response_model=OffsiteAdResponse, response_model_by_alias=True)
def check_offsite_ad(request: OffsiteAdRequest) -> OffsiteAdResponse:
    """The profit if the sale came from an Offsite Ad, or what the ad fee's cap does to the result."""
    try:
        return offsite_ad(request)
    except FullCostsInputError as exc:
        raise HTTPException(
            status_code=422,
            detail=[{"type": "value_error", "loc": ["body", "costs", p.field], "msg": p.message} for p in exc.problems],
        ) from exc
