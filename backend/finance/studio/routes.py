"""HTTP surface for the Cross-Border Scenario Studio."""

from fastapi import APIRouter, HTTPException

from ..engine import InvalidUnitEconomicsInputError, NonFiniteOutputError
from .schemas import StudioAnalysisRequest, StudioAnalysisResponse
from .service import InvalidStudioInputError, analyse_scenarios

router = APIRouter(prefix="/api/v1/studio", tags=["scenario-studio"])


@router.post(
    "/analysis",
    response_model=StudioAnalysisResponse,
    response_model_by_alias=True,  # camelCase JSON
    response_model_exclude_none=True,  # omit fields that do not apply
)
def analyse_studio(request: StudioAnalysisRequest) -> StudioAnalysisResponse:
    """Analyse Best, Base and Worst scenarios for one cross-border product unit."""
    try:
        analysis = analyse_scenarios(
            base=request.base_inputs(),
            best_overrides=request.best_overrides(),
            worst_overrides=request.worst_overrides(),
        )
    except (
        InvalidStudioInputError,
        InvalidUnitEconomicsInputError,
        NonFiniteOutputError,
    ) as exc:
        # Pydantic bounds make these unreachable today; kept so API behaviour
        # stays a clean 422 if the validation layers ever drift apart. Same
        # {"detail": [{type, loc, msg}]} shape as request-validation errors.
        raise HTTPException(
            status_code=422,
            detail=[{"type": "engine_error", "loc": ["body"], "msg": str(exc)}],
        ) from exc
    return StudioAnalysisResponse.from_analysis(request, analysis)
