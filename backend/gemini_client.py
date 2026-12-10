import os
from pathlib import Path
import time

from dotenv import load_dotenv
from google import genai
from google.genai import types
from google.genai.errors import APIError

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
MAX_TRANSIENT_RETRIES = 2
INITIAL_RETRY_DELAY_SECONDS = 0.5
TRANSIENT_STATUS_CODES = frozenset({429, 503})
TRANSIENT_ERROR_STATUSES = frozenset({"UNAVAILABLE", "RESOURCE_EXHAUSTED"})

# Load backend/.env regardless of the working directory uvicorn is launched from.
load_dotenv(Path(__file__).resolve().parent / ".env")


class GeminiConfigError(RuntimeError):
    """Raised when Gemini configuration is missing or invalid."""


def get_gemini_api_key() -> str | None:
    """Return the configured Gemini API key, or None if unset."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    return api_key or None


def get_default_model() -> str:
    """Return the configured default Gemini model name."""
    model = os.getenv("GEMINI_MODEL", "").strip()
    return model or DEFAULT_GEMINI_MODEL


def get_gemini_client() -> genai.Client:
    """Build a Google GenAI client using the configured API key."""
    api_key = get_gemini_api_key()
    if not api_key:
        raise GeminiConfigError("GEMINI_API_KEY is not configured in backend/.env.")
    return genai.Client(api_key=api_key)


def _is_transient_api_error(exc: APIError) -> bool:
    """Return True only for transient 503/429 or temporary unavailable API errors."""
    if exc.code in TRANSIENT_STATUS_CODES:
        return True
    status = str(exc.status or "").upper()
    if status in TRANSIENT_ERROR_STATUSES:
        return True
    return exc.code in (None, 0) and "unavailable" in str(exc).lower()


def _generate_content(
    prompt: str,
    model: str | None = None,
    config: types.GenerateContentConfig | None = None,
) -> tuple[str, str]:
    """Call Gemini generate_content with bounded retries for transient errors."""
    resolved_model = (model or "").strip() or get_default_model()
    client = get_gemini_client()

    for attempt in range(MAX_TRANSIENT_RETRIES + 1):
        try:
            response = client.models.generate_content(
                model=resolved_model,
                contents=prompt,
                config=config,
            )
            return (response.text or ""), resolved_model
        except APIError as exc:
            if attempt >= MAX_TRANSIENT_RETRIES or not _is_transient_api_error(exc):
                raise
            time.sleep(INITIAL_RETRY_DELAY_SECONDS * (2**attempt))

    raise AssertionError("Unreachable retry state.")


def generate_text(prompt: str, model: str | None = None) -> tuple[str, str]:
    """Generate plain text from Gemini for the given prompt."""
    return _generate_content(prompt=prompt, model=model)


def generate_structured_json(
    prompt: str,
    response_schema: object,
    system_instruction: str | None = None,
    model: str | None = None,
    temperature: float = 0.1,
) -> tuple[str, str]:
    """Generate schema-constrained JSON text from Gemini."""
    config = types.GenerateContentConfig(
        system_instruction=system_instruction,
        temperature=temperature,
        response_mime_type="application/json",
        response_schema=response_schema,
    )
    return _generate_content(prompt=prompt, model=model, config=config)
