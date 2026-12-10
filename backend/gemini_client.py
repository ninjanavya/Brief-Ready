import logging
import os
from pathlib import Path
import time

from dotenv import load_dotenv
from google import genai
from google.genai import types
from google.genai.errors import APIError
import httpx2
import requests

logger = logging.getLogger(__name__)

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
DEFAULT_GEMINI_TIMEOUT_MS = 30_000
MAX_TRANSIENT_RETRIES = 2
INITIAL_RETRY_DELAY_SECONDS = 0.5
TRANSIENT_STATUS_CODES = frozenset({429, 503})
TRANSIENT_ERROR_STATUSES = frozenset({"UNAVAILABLE", "RESOURCE_EXHAUSTED"})
TIMEOUT_EXCEPTIONS = (httpx2.TimeoutException, requests.exceptions.Timeout, TimeoutError)
TRANSPORT_EXCEPTIONS = (
    httpx2.HTTPError,
    requests.exceptions.RequestException,
    OSError,
)

# Load backend/.env regardless of the working directory uvicorn is launched from.
load_dotenv(Path(__file__).resolve().parent / ".env")


class GeminiConfigError(RuntimeError):
    """Raised when Gemini configuration is missing or invalid."""


class GeminiTimeoutError(RuntimeError):
    """Raised when a Gemini API request exceeds the configured timeout."""


class GeminiServiceError(RuntimeError):
    """Raised when Gemini fails due to upstream API or network transport errors."""


def get_gemini_api_key() -> str | None:
    """Return the configured Gemini API key, or None if unset."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    return api_key or None


def get_default_model() -> str:
    """Return the configured default Gemini model name."""
    model = os.getenv("GEMINI_MODEL", "").strip()
    return model or DEFAULT_GEMINI_MODEL


def get_gemini_timeout_ms() -> int:
    """Return the configured Gemini HTTP timeout in milliseconds."""
    raw = os.getenv("GEMINI_TIMEOUT_MS", "").strip()
    if not raw:
        return DEFAULT_GEMINI_TIMEOUT_MS
    try:
        value = int(raw)
        return value if value > 0 else DEFAULT_GEMINI_TIMEOUT_MS
    except ValueError:
        return DEFAULT_GEMINI_TIMEOUT_MS


def get_gemini_client() -> genai.Client:
    """Build a Google GenAI client using the configured API key and timeout."""
    api_key = get_gemini_api_key()
    if not api_key:
        raise GeminiConfigError("GEMINI_API_KEY is not configured.")
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=get_gemini_timeout_ms()),
    )


def _is_transient_api_error(exc: APIError) -> bool:
    """Return True only for transient 503/429 or temporary unavailable API errors."""
    if exc.code in TRANSIENT_STATUS_CODES:
        return True
    status = str(exc.status or "").upper()
    if status in TRANSIENT_ERROR_STATUSES:
        return True
    return exc.code in (None, 0) and "unavailable" in str(exc).lower()


def _to_safe_api_exception(exc: APIError) -> RuntimeError:
    """Translate a Google GenAI APIError into a safe, user-friendly exception."""
    status = str(exc.status or "").upper()
    if exc.code == 504 or status == "DEADLINE_EXCEEDED":
        return GeminiTimeoutError("The AI service timed out. Please try again.")
    if exc.code in (401, 403):
        return GeminiServiceError(
            "AI service authentication or permission error. Please contact the administrator."
        )
    if exc.code == 429 or status == "RESOURCE_EXHAUSTED":
        return GeminiServiceError(
            "The AI service is temporarily rate-limited. Please wait a moment and try again."
        )
    if exc.code == 503 or status == "UNAVAILABLE":
        return GeminiServiceError(
            "The AI service is temporarily unavailable due to high demand. Please try again shortly."
        )
    return GeminiServiceError(
        "The AI service encountered an error while processing your request. Please try again."
    )


def _generate_content(
    prompt: str,
    model: str | None = None,
    config: types.GenerateContentConfig | None = None,
) -> tuple[str, str]:
    """Call Gemini generate_content with timeout and bounded retries for transient errors."""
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
                logger.warning(
                    "Gemini APIError (attempt=%s/%s, code=%s, status=%s)",
                    attempt + 1,
                    MAX_TRANSIENT_RETRIES + 1,
                    exc.code,
                    exc.status,
                )
                raise _to_safe_api_exception(exc) from exc
            time.sleep(INITIAL_RETRY_DELAY_SECONDS * (2**attempt))
        except TIMEOUT_EXCEPTIONS as exc:
            if attempt >= MAX_TRANSIENT_RETRIES:
                logger.warning(
                    "Gemini request timed out after %s attempts (%s)",
                    attempt + 1,
                    type(exc).__name__,
                )
                raise GeminiTimeoutError(
                    "The AI service took too long to respond. Please try again."
                ) from exc
            time.sleep(INITIAL_RETRY_DELAY_SECONDS * (2**attempt))
        except TRANSPORT_EXCEPTIONS as exc:
            if attempt >= MAX_TRANSIENT_RETRIES:
                logger.warning(
                    "Gemini transport failure after %s attempts (%s)",
                    attempt + 1,
                    type(exc).__name__,
                )
                raise GeminiServiceError(
                    "Unable to reach the AI service right now. Please try again shortly."
                ) from exc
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
