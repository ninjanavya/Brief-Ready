import logging
import os
from pathlib import Path
import random
import time

from dotenv import load_dotenv
from google import genai
from google.genai import types
from google.genai.errors import APIError
import httpx2
import requests

logger = logging.getLogger(__name__)

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
DEFAULT_GEMINI_TIMEOUT_MS = 25_000
MAX_TRANSIENT_RETRIES = 2
MAX_TIMEOUT_RETRIES = 1
INITIAL_RETRY_DELAY_SECONDS = 0.5
MAX_UNAVAILABLE_RETRIES = 4
INITIAL_UNAVAILABLE_RETRY_DELAY_SECONDS = 1.0
MAX_UNAVAILABLE_RETRY_DELAY_SECONDS = 8.0
UNAVAILABLE_JITTER_FACTOR_MIN = 0.75
UNAVAILABLE_JITTER_FACTOR_MAX = 1.25
MAX_UNAVAILABLE_TOTAL_SLEEP_SECONDS = 12.0
MAX_RETRY_WALL_TIME_SECONDS = 50.0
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


class GeminiTransientError(GeminiServiceError):
    """Raised when Gemini fails transiently due to capacity overload or rate limiting."""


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


def get_gemini_client(timeout_ms: int | None = None) -> genai.Client:
    """Build a Google GenAI client using the configured API key and timeout."""
    api_key = get_gemini_api_key()
    if not api_key:
        raise GeminiConfigError("GEMINI_API_KEY is not configured.")
    resolved_timeout_ms = (
        timeout_ms
        if timeout_ms is not None and timeout_ms > 0
        else get_gemini_timeout_ms()
    )
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=resolved_timeout_ms),
    )


def _is_unavailable_api_error(exc: APIError) -> bool:
    """Return True when APIError represents a transient 503 / UNAVAILABLE capacity error."""
    if exc.code == 503:
        return True
    status = str(exc.status or "").upper()
    if status == "UNAVAILABLE":
        return True
    return exc.code in (None, 0) and "unavailable" in str(exc).lower()


def _is_transient_api_error(exc: APIError) -> bool:
    """Return True only for transient 503/429 or temporary unavailable API errors."""
    if exc.code in TRANSIENT_STATUS_CODES:
        return True
    status = str(exc.status or "").upper()
    if status in TRANSIENT_ERROR_STATUSES:
        return True
    return _is_unavailable_api_error(exc)


def _compute_unavailable_retry_delay(attempt: int) -> float:
    """Compute bounded exponential backoff with random jitter for 503/UNAVAILABLE retries."""
    base_delay = min(
        MAX_UNAVAILABLE_RETRY_DELAY_SECONDS,
        INITIAL_UNAVAILABLE_RETRY_DELAY_SECONDS * (2**attempt),
    )
    jitter_factor = random.uniform(
        UNAVAILABLE_JITTER_FACTOR_MIN,
        UNAVAILABLE_JITTER_FACTOR_MAX,
    )
    return round(base_delay * jitter_factor, 3)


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
        return GeminiTransientError(
            "The AI service is temporarily rate-limited. Please wait a few seconds and try again."
        )
    if _is_unavailable_api_error(exc):
        return GeminiTransientError(
            "The AI service is temporarily unavailable due to high demand. Please wait a few seconds and try again."
        )
    return GeminiServiceError(
        "The AI service encountered an error while processing your request. Please try again."
    )


def _generate_content(
    prompt: str,
    model: str | None = None,
    config: types.GenerateContentConfig | None = None,
    deadline: float | None = None,
) -> tuple[str, str]:
    """Call Gemini generate_content with timeout and bounded retries for transient errors."""
    resolved_model = (model or "").strip() or get_default_model()
    started_at = time.monotonic()
    effective_deadline = started_at + MAX_RETRY_WALL_TIME_SECONDS
    if deadline is not None:
        effective_deadline = min(effective_deadline, deadline)

    initial_remaining = effective_deadline - started_at
    if deadline is not None and initial_remaining <= 0:
        logger.warning("Gemini request skipped because shared deadline is already exhausted")
        raise GeminiTimeoutError(
            "The AI service took too long to respond. Please try again."
        )

    configured_timeout_ms = get_gemini_timeout_ms()
    if deadline is not None and initial_remaining * 1000 < configured_timeout_ms:
        client = get_gemini_client(timeout_ms=max(1_000, int(initial_remaining * 1000)))
    else:
        client = get_gemini_client()

    max_attempts = max(MAX_TRANSIENT_RETRIES, MAX_UNAVAILABLE_RETRIES, MAX_TIMEOUT_RETRIES) + 1
    total_sleep_seconds = 0.0

    def _next_retry_delay_or_none(planned_delay: float) -> float | None:
        remaining_wall = effective_deadline - time.monotonic()
        if remaining_wall <= 0:
            return None
        bounded_delay = min(planned_delay, remaining_wall)
        if remaining_wall - bounded_delay <= 0:
            return None
        return bounded_delay

    for attempt in range(max_attempts):
        try:
            response = client.models.generate_content(
                model=resolved_model,
                contents=prompt,
                config=config,
            )
            return (response.text or ""), resolved_model
        except APIError as exc:
            is_unavailable = _is_unavailable_api_error(exc)
            max_retries_for_exc = (
                MAX_UNAVAILABLE_RETRIES if is_unavailable else MAX_TRANSIENT_RETRIES
            )
            if attempt >= max_retries_for_exc or not _is_transient_api_error(exc):
                logger.warning(
                    "Gemini APIError (attempt=%s/%s, code=%s, status=%s)",
                    attempt + 1,
                    max_retries_for_exc + 1,
                    exc.code,
                    exc.status,
                )
                raise _to_safe_api_exception(exc) from exc

            if is_unavailable:
                delay = _compute_unavailable_retry_delay(attempt)
                remaining_budget = MAX_UNAVAILABLE_TOTAL_SLEEP_SECONDS - total_sleep_seconds
                if remaining_budget <= 0:
                    logger.warning(
                        "Gemini APIError retry budget exhausted (attempt=%s/%s, code=%s, status=%s)",
                        attempt + 1,
                        max_retries_for_exc + 1,
                        exc.code,
                        exc.status,
                    )
                    raise _to_safe_api_exception(exc) from exc
                delay = min(delay, remaining_budget)
            else:
                delay = INITIAL_RETRY_DELAY_SECONDS * (2**attempt)

            bounded_delay = _next_retry_delay_or_none(delay)
            if bounded_delay is None:
                logger.warning(
                    "Gemini APIError wall-time budget exhausted (attempt=%s/%s, code=%s, status=%s)",
                    attempt + 1,
                    max_retries_for_exc + 1,
                    exc.code,
                    exc.status,
                )
                raise _to_safe_api_exception(exc) from exc

            total_sleep_seconds += bounded_delay
            time.sleep(bounded_delay)
        except TIMEOUT_EXCEPTIONS as exc:
            if attempt >= MAX_TIMEOUT_RETRIES:
                logger.warning(
                    "Gemini request timed out after %s attempts (%s)",
                    attempt + 1,
                    type(exc).__name__,
                )
                raise GeminiTimeoutError(
                    "The AI service took too long to respond. Please try again."
                ) from exc
            bounded_delay = _next_retry_delay_or_none(
                INITIAL_RETRY_DELAY_SECONDS * (2**attempt)
            )
            if bounded_delay is None:
                logger.warning(
                    "Gemini timeout wall-time budget exhausted after %s attempts (%s)",
                    attempt + 1,
                    type(exc).__name__,
                )
                raise GeminiTimeoutError(
                    "The AI service took too long to respond. Please try again."
                ) from exc
            total_sleep_seconds += bounded_delay
            time.sleep(bounded_delay)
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
            bounded_delay = _next_retry_delay_or_none(
                INITIAL_RETRY_DELAY_SECONDS * (2**attempt)
            )
            if bounded_delay is None:
                logger.warning(
                    "Gemini transport wall-time budget exhausted after %s attempts (%s)",
                    attempt + 1,
                    type(exc).__name__,
                )
                raise GeminiServiceError(
                    "Unable to reach the AI service right now. Please try again shortly."
                ) from exc
            total_sleep_seconds += bounded_delay
            time.sleep(bounded_delay)

    raise AssertionError("Unreachable retry state.")


def generate_text(
    prompt: str,
    model: str | None = None,
    deadline: float | None = None,
) -> tuple[str, str]:
    """Generate plain text from Gemini for the given prompt."""
    return _generate_content(prompt=prompt, model=model, deadline=deadline)


def generate_structured_json(
    prompt: str,
    response_schema: object,
    system_instruction: str | None = None,
    model: str | None = None,
    temperature: float = 0.1,
    deadline: float | None = None,
) -> tuple[str, str]:
    """Generate schema-constrained JSON text from Gemini."""
    config = types.GenerateContentConfig(
        system_instruction=system_instruction,
        temperature=temperature,
        response_mime_type="application/json",
        response_schema=response_schema,
    )
    return _generate_content(
        prompt=prompt,
        model=model,
        config=config,
        deadline=deadline,
    )
