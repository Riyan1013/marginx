"""HTTP surface for Market Legends."""

from functools import lru_cache

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse, Response

from ..engine import InvalidUnitEconomicsInputError, NonFiniteOutputError
from ..studio.service import InvalidStudioInputError
from .adapter import forge
from .artwork import ArtworkError, ArtworkService
from .schemas import ArtworkRequest, ForgeRequest, ForgeResponse, to_response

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


@lru_cache(maxsize=1)
def get_artwork_service() -> ArtworkService:
    """One service per process, so the rate limit and daily cap are shared."""
    return ArtworkService()


@router.post(
    "/artwork",
    response_class=Response,
    responses={200: {"content": {"image/jpeg": {}}}, 429: {}, 502: {}, 503: {}, 504: {}},
)
def card_artwork(
    request: ArtworkRequest, service: ArtworkService = Depends(get_artwork_service)
) -> Response:
    """Generate card artwork from the category and a short description only.

    Returns the image bytes. Errors are JSON {"detail": {"code", "message"}}
    with fixed messages that never contain credentials.
    """
    try:
        artwork = service.generate(request.category, request.description)
    except ArtworkError as exc:
        headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after else None
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": {"code": exc.code, "message": exc.message}},
            headers=headers,
        )
    return Response(
        content=artwork.image,
        media_type=artwork.media_type,
        headers={"Cache-Control": "no-store", "X-Artwork-Prompt-Version": artwork.prompt_version},
    )
