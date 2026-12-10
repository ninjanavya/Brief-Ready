from collections import defaultdict, deque
import os
import threading
import time

from fastapi import HTTPException, Request

DEFAULT_RATE_LIMIT_MAX_REQUESTS = 15
DEFAULT_RATE_LIMIT_WINDOW_SECONDS = 60
MAX_TRACKED_IPS = 10_000


def _read_positive_int(env_name: str, default: int) -> int:
    """Read a positive integer environment variable with safe fallback."""
    raw = os.getenv(env_name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
        return value if value > 0 else default
    except ValueError:
        return default


def get_client_ip(request: Request) -> str:
    """Extract client IP, preferring the first X-Forwarded-For hop behind proxies."""
    forwarded_for = request.headers.get("x-forwarded-for", "").strip()
    if forwarded_for:
        first_hop = forwarded_for.split(",")[0].strip()
        if first_hop:
            return first_hop
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


class SlidingWindowRateLimiter:
    """Lightweight in-memory per-IP sliding-window rate limiter."""

    def __init__(self, max_requests: int, window_seconds: int) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _prune_stale_keys(self, cutoff: float) -> None:
        """Evict expired IP buckets to keep memory bounded."""
        stale_keys = [
            ip
            for ip, timestamps in self._hits.items()
            if not timestamps or timestamps[-1] <= cutoff
        ]
        for key in stale_keys:
            del self._hits[key]

    def check(self, client_ip: str, now: float | None = None) -> tuple[bool, int]:
        """Record request if allowed; return (allowed, retry_after_seconds)."""
        current = time.monotonic() if now is None else now
        cutoff = current - self.window_seconds

        with self._lock:
            if len(self._hits) >= MAX_TRACKED_IPS:
                self._prune_stale_keys(cutoff)

            bucket = self._hits[client_ip]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= self.max_requests:
                retry_after = max(1, int(self.window_seconds - (current - bucket[0])) + 1)
                return False, retry_after

            bucket.append(current)
            return True, 0

    def reset(self) -> None:
        """Clear all tracked rate-limit buckets."""
        with self._lock:
            self._hits.clear()


ai_rate_limiter = SlidingWindowRateLimiter(
    max_requests=_read_positive_int(
        "RATE_LIMIT_MAX_REQUESTS",
        DEFAULT_RATE_LIMIT_MAX_REQUESTS,
    ),
    window_seconds=_read_positive_int(
        "RATE_LIMIT_WINDOW_SECONDS",
        DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
    ),
)


def enforce_ai_rate_limit(request: Request) -> None:
    """FastAPI dependency enforcing per-IP rate limits on AI-generating endpoints."""
    client_ip = get_client_ip(request)
    allowed, retry_after = ai_rate_limiter.check(client_ip)
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail=(
                "Rate limit exceeded. Too many AI requests from this IP; "
                f"please wait {retry_after} seconds and try again."
            ),
            headers={"Retry-After": str(retry_after)},
        )
