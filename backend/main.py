import os

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from google.genai.errors import APIError
from pydantic import BaseModel, Field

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
    generate_text,
    get_default_model,
    get_gemini_api_key,
)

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


class GenerateRequest(BaseModel):
    """Request payload for Gemini text generation."""

    prompt: str = Field(..., min_length=1)
    model: str | None = None


class GenerateResponse(BaseModel):
    """Response payload containing generated Gemini output."""

    text: str
    model: str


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


@app.post("/api/gemini/generate", response_model=GenerateResponse)
def gemini_generate(payload: GenerateRequest):
    """Generate a response from Gemini using the configured backend client."""
    try:
        text, model = generate_text(prompt=payload.prompt, model=payload.model)
    except GeminiConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except APIError as exc:
        raise HTTPException(status_code=502, detail=f"Gemini API error: {exc}") from exc
    return GenerateResponse(text=text, model=model)


@app.post("/api/analyze", response_model=AnalyzeResponse)
def analyze_brief(payload: AnalyzeRequest):
    """Extract Confirmed, Unclear, and Missing requirements from a project request."""
    try:
        return analyze_project_request(payload.project_request)
    except GeminiConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (APIError, AnalysisValidationError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/clarifications", response_model=ClarificationsResponse)
def create_clarifications(payload: ClarificationsRequest):
    """Generate prioritized clarification questions for Unclear and Missing findings."""
    try:
        return generate_clarifications(payload)
    except GeminiConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (APIError, ClarificationValidationError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/deliverables", response_model=DeliverablesResponse)
def create_deliverables(payload: DeliverablesRequest):
    """Generate a practical deliverables checklist from analysis findings."""
    try:
        return generate_deliverables(payload)
    except GeminiConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (APIError, DeliverablesValidationError) as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
