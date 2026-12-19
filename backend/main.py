import logging
import os

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from google.genai.errors import APIError

from analysis import (
    AnalysisValidationError,
    AnalyzeRequest,
    AnalyzeResponse,
    analyze_project_request,
)
from clarifications import (
    ClarificationValidationError,
    ClarificationsRequest,
    ClarificationsResponse,
    generate_clarifications,
)
from deliverables import (
    DeliverablesRequest,
    DeliverablesResponse,
    DeliverablesValidationError,
    generate_deliverables,
)
from gemini_client import (
    GeminiConfigError,
    GeminiServiceError,
    GeminiTimeoutError,
    GeminiTransientError,
    get_default_model,
    get_gemini_api_key,
)
from rate_limiter import enforce_ai_rate_limit

logger = logging.getLogger(__name__)

DEFAULT_LOCAL_CORS_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
)


def get_cors_origins() -> list[str]:
    """Return deduplicated CORS origins combining local defaults and CORS_ORIGINS."""
    raw = os.getenv("CORS_ORIGINS", "")
    configured = [
        origin.strip().rstrip("/")
        for origin in raw.split(",")
        if origin.strip() and origin.strip() != "*"
    ]
    origins: list[str] = []
    for origin in (*DEFAULT_LOCAL_CORS_ORIGINS, *configured):
        if origin not in origins:
            origins.append(origin)
    return origins


app = FastAPI(title="Brief Ready API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.get("/health")
@app.get("/api/health")
def health_check():
    """Return service health status."""
    return {"status": "ok"}


@app.get("/api/gemini/health")
def gemini_health_check():
    """Report whether the Gemini API key is configured without exposing it."""
    configured = get_gemini_api_key() is not None
    return {
        "status": "configured" if configured else "unconfigured",
        "model": get_default_model(),
    }


def _run_ai_endpoint(handler, *args):
    """Execute an AI handler and map failures to safe, user-friendly HTTP responses."""
    try:
        return handler(*args)
    except GeminiConfigError as exc:
        logger.error("Gemini configuration error: %s", exc)
        raise HTTPException(
            status_code=503,
            detail="AI service is not configured on the server.",
        ) from exc
    except GeminiTimeoutError as exc:
        logger.warning("Gemini request timed out: %s", exc)
        raise HTTPException(status_code=504, detail=str(exc)) from exc
    except GeminiTransientError as exc:
        logger.warning("Transient Gemini availability error: %s", exc)
        raise HTTPException(
            status_code=503,
            detail=str(exc),
            headers={"Retry-After": "5"},
        ) from exc
    except GeminiServiceError as exc:
        logger.warning("Gemini service error: %s", exc)
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except APIError as exc:
        logger.warning("Unhandled Gemini APIError (code=%s)", getattr(exc, "code", None))
        raise HTTPException(
            status_code=502,
            detail="The AI service could not complete the request. Please try again.",
        ) from exc
    except (
        AnalysisValidationError,
        ClarificationValidationError,
        DeliverablesValidationError,
    ) as exc:
        logger.warning("AI output validation error: %s", exc)
        raise HTTPException(
            status_code=502,
            detail="The AI returned an invalid response. Please try again.",
        ) from exc
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unexpected error while handling AI endpoint")
        raise HTTPException(
            status_code=500,
            detail="An unexpected server error occurred. Please try again.",
        ) from exc


@app.post(
    "/api/analyze",
    response_model=AnalyzeResponse,
    dependencies=[Depends(enforce_ai_rate_limit)],
)
def analyze_brief(payload: AnalyzeRequest):
    """Extract Confirmed, Unclear, and Missing requirements from a project request."""
    return _run_ai_endpoint(analyze_project_request, payload.project_request)


@app.post(
    "/api/clarifications",
    response_model=ClarificationsResponse,
    dependencies=[Depends(enforce_ai_rate_limit)],
)
def create_clarifications(payload: ClarificationsRequest):
    """Generate prioritized clarification questions for Unclear and Missing findings."""
    return _run_ai_endpoint(generate_clarifications, payload)


@app.post(
    "/api/deliverables",
    response_model=DeliverablesResponse,
    dependencies=[Depends(enforce_ai_rate_limit)],
)
def create_deliverables(payload: DeliverablesRequest):
    """Generate a practical deliverables checklist from analysis findings."""
    return _run_ai_endpoint(generate_deliverables, payload)
