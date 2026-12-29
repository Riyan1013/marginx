
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from finance.analyst.routes import router as analyst_router
from finance.fullcosts.feepresets import include_fee_presets
from finance.fullcosts.bulk import include_bulk_check
from finance.fullcosts import include_full_costs
from finance.legends import include_legends
from finance.rates.routes import router as rates_router
from finance.routes import router as finance_router
from finance.safety import install_safety
from finance.studio.routes import router as studio_router


app = FastAPI(
    title="MarginX API",
    description="Financial intelligence backend for MarginX",
    version="0.1.0",
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request,
    exc: RequestValidationError,
):
    safe_errors = [
        {
            key: value
            for key, value in error.items()
            if key not in {"input", "ctx"}
        }
        for error in exc.errors()
    ]

    return JSONResponse(
        status_code=422,
        content={"detail": safe_errors},
    )


app.include_router(finance_router)
app.include_router(studio_router)
app.include_router(rates_router)
app.include_router(analyst_router)
include_full_costs(app)  # Full costs (Preview), only while COST_MODEL_ENABLED is on
include_bulk_check(app)  # Bulk check, together with Full costs
include_fee_presets(app)  # Etsy's fees for Full costs, together with it
include_legends(app)  # Market Legends, behind finance/legends/config.py
install_safety(app)  # rate limits on Studio and the AI Analyst (finance/safety)


@app.get("/")
def root():
    return {
        "message": "Welcome to MarginX API",
        "status": "running",
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "MarginX API",
    }
