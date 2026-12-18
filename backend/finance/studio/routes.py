"""HTTP surface for the Cross-Border Scenario Studio."""

from collections.abc import Callable
from typing import TypeVar

from fastapi import APIRouter, HTTPException

from ..engine import InvalidUnitEconomicsInputError, NonFiniteOutputError
from .schemas import (
    CurrenciesResponse,
    StudioAnalysisRequest,
    StudioAnalysisResponse,
    StudioSensitivityRequest,
    StudioSensitivityResponse,
)
from .sensitivity import analyse_sensitivity
from .service import InvalidStudioInputError, analyse_scenarios

router = APIRouter(prefix="/api/v1/studio", tags=["scenario-studio"])

T = TypeVar("T")


def _run_engine(compute: Callable[[], T]) -> T:
    """Run an engine computation; engine-level rejections become a 422.

    Pydantic bounds make these unreachable today; kept so API behaviour stays
    a clean 422 if the validation layers ever drift apart. Same
    {"detail": [{type, loc, msg}]} shape as request-validation errors.
    """
    try:
        return compute()
    except (
        InvalidStudioInputError,
        InvalidUnitEconomicsInputError,
        NonFiniteOutputError,
    ) as exc:
        raise HTTPException(
            status_code=422,
            detail=[{"type": "engine_error", "loc": ["body"], "msg": str(exc)}],
        ) from exc


@router.post(
    "/analysis",
    response_model=StudioAnalysisResponse,
    response_model_by_alias=True,  # camelCase JSON
    response_model_exclude_none=True,  # omit fields that do not apply
)
def analyse_studio(request: StudioAnalysisRequest) -> StudioAnalysisResponse:
    """Analyse Best, Base and Worst scenarios for one cross-border product unit."""
    analysis = _run_engine(
        lambda: analyse_scenarios(
            base=request.base_inputs(),
            best_overrides=request.best_overrides(),
            worst_overrides=request.worst_overrides(),
            quote=request.exchange_rate_quote,
        )
    )
    return StudioAnalysisResponse.from_analysis(request, analysis)


@router.post(
    "/sensitivity",
    response_model=StudioSensitivityResponse,
    response_model_by_alias=True,
    response_model_exclude_none=True,
)
def studio_sensitivity(request: StudioSensitivityRequest) -> StudioSensitivityResponse:
    """What moves profit: each input moved by +/- stepPercent, and profit across exchange rates.

    Every figure is an engine run of the chosen scenario with one input changed.
    """
    body = request.analysis

    def compute():
        analysis = analyse_scenarios(
            base=body.base_inputs(),
            best_overrides=body.best_overrides(),
            worst_overrides=body.worst_overrides(),
            quote=body.exchange_rate_quote,
        )
        effective = analysis.scenarios[request.scenario].inputs
        return analyse_sensitivity(
            effective, step_percent=request.step_percent, quote=body.exchange_rate_quote
        )

    return StudioSensitivityResponse.from_sensitivity(request, _run_engine(compute))


@router.get(
    "/currencies",
    response_model=CurrenciesResponse,
    response_model_by_alias=True,
)
def studio_currencies() -> CurrenciesResponse:
    """The ISO 4217 currencies the Studio accepts, with their decimal places.

    Rates are entered manually; this lists what a request may use, not live rates.
    """
    return CurrenciesResponse.build()
