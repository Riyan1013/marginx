"""HTTP surface for the AI Analyst.

GET  /api/v1/analyst/status   -> {"available", "provider", "model", "fallback"}  (no AI call)
POST /api/v1/analyst/explain  -> grounded explanation segments
    503  not configured / key rejected      502  AI error, refusal or failed grounding
    422  invalid analysis inputs (same shape as the Studio API)
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field

from ..engine import InvalidUnitEconomicsInputError, NonFiniteOutputError
from ..studio.schemas import StudioAnalysisRequest, _Model
from ..studio.service import InvalidStudioInputError
from .grounding import Segment
from .providers import Provider, default_providers
from .service import AnalystFailedError, AnalystUnavailableError, explain, first_configured

router = APIRouter(prefix="/api/v1/analyst", tags=["ai-analyst"])


def get_providers() -> list[Provider]:
    """Providers in fallback order (Gemini, Groq). A dependency so tests can swap in mocks."""
    return default_providers()


class ExplainRequest(_Model):
    analysis: StudioAnalysisRequest
    question: str | None = Field(default=None, max_length=300)


class SegmentOut(_Model):
    type: Literal["text", "fact"]
    text: str | None = None
    id: str | None = None
    display: str | None = None
    label: str | None = None

    @classmethod
    def from_segment(cls, segment: Segment) -> "SegmentOut":
        if segment.type == "fact":
            return cls(type="fact", id=segment.fact_id, display=segment.text, label=segment.label)
        return cls(type="text", text=segment.text)


class SectionOut(_Model):
    title: str
    body: list[SegmentOut]


class ExplainResponse(_Model):
    headline: list[SegmentOut]
    sections: list[SectionOut]
    provider: str
    model: str
    fact_count: int
    attempts: int
    fallback_used: bool


class StatusResponse(_Model):
    available: bool
    provider: str | None = None  # the provider that will be tried first
    model: str | None = None
    fallback: str | None = None  # the next configured provider, if any


@router.get("/status", response_model=StatusResponse, response_model_by_alias=True)
def analyst_status(providers: list[Provider] = Depends(get_providers)) -> StatusResponse:
    configured = [provider for provider in providers if provider.configured()]
    primary = first_configured(providers)
    if primary is None:
        return StatusResponse(available=False)
    fallback = configured[1].label if len(configured) > 1 else None
    return StatusResponse(available=True, provider=primary.label, model=primary.model, fallback=fallback)


@router.post(
    "/explain",
    response_model=ExplainResponse,
    response_model_by_alias=True,
    response_model_exclude_none=True,
)
def analyst_explain(
    request: ExplainRequest,
    providers: list[Provider] = Depends(get_providers),
) -> ExplainResponse:
    question = (request.question or "").strip() or None
    try:
        result = explain(request.analysis, question, providers=providers)
    except AnalystUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except AnalystFailedError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except (InvalidStudioInputError, InvalidUnitEconomicsInputError, NonFiniteOutputError) as exc:
        raise HTTPException(
            status_code=422,
            detail=[{"type": "engine_error", "loc": ["body", "analysis"], "msg": str(exc)}],
        ) from exc
    return ExplainResponse(
        headline=[SegmentOut.from_segment(s) for s in result.headline],
        sections=[
            SectionOut(title=section.title, body=[SegmentOut.from_segment(s) for s in section.body])
            for section in result.sections
        ],
        provider=result.provider,
        model=result.model,
        fact_count=result.fact_count,
        attempts=result.attempts,
        fallback_used=result.fallback_used,
    )
