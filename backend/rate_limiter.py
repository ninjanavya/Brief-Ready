from collections import defaultdict, deque
import ipaddress
import os
import threading
import time

from fastapi import HTTPException, Request

DEFAULT_RATE_LIMIT_MAX_REQUESTS = 15
DEFAULT_RATE_LIMIT_WINDOW_SECONDS = 60
DEFAULT_GLOBAL_RATE_LIMIT_MAX_REQUESTS = 60
DEFAULT_GLOBAL_RATE_LIMIT_WINDOW_SECONDS = 60
MAX_RATE_LIMIT_MAX_REQUESTS = 1_000
MAX_GLOBAL_RATE_LIMIT_MAX_REQUESTS = 10_000
MAX_RATE_LIMIT_WINDOW_SECONDS = 3_600
MAX_TRACKED_IPS = 10_000
_GLOBAL_BUCKET_KEY = "__global__"


def _read_positive_int(
    env_name: str,
    default: int,
    *,
    max_value: int | None = None,
) -> int:
    """Read a bounded positive integer environment variable with safe fallback."""
    raw = os.getenv(env_name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    if value <= 0 or (max_value is not None and value > max_value):
        return default
    return value


def _parse_valid_ip(candidate: str | None) -> str | None:
    """Parse candidate with ipaddress.ip_address(), returning canonical string or None."""
    if not isinstance(candidate, str):
        return None
    cleaned = candidate.strip()
    if not cleaned:
        return None
    try:
        return str(ipaddress.ip_address(cleaned))
    except ValueError:
        return None


def get_client_ip(request: Request) -> str:
    """Extract client IP from validated leftmost X-Forwarded-For or request.client.host."""
    forwarded_for = request.headers.get("x-forwarded-for", "").strip()
    if forwarded_for:
        first_hop = forwarded_for.split(",")[0].strip()
        valid_forwarded = _parse_valid_ip(first_hop)
        if valid_forwarded is not None:
            return valid_forwarded
    if request.client and request.client.host:
        client_host = request.client.host.strip()
        if client_host:
            return _parse_valid_ip(client_host) or client_host
    return "unknown"


class SlidingWindowRateLimiter:
    """Lightweight in-memory sliding-window rate limiter with bounded key storage."""

    def __init__(
        self,
        max_requests: int,
        window_seconds: int,
        *,
        max_tracked_ips: int = MAX_TRACKED_IPS,
    ) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.max_tracked_ips = max(1, max_tracked_ips)
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _prune_stale_keys_unlocked(self, cutoff: float) -> None:
        """Evict expired buckets whose latest hit is outside the active window."""
        stale_keys = [
            ip
            for ip, timestamps in self._hits.items()
            if not timestamps or timestamps[-1] <= cutoff
        ]
        for key in stale_keys:
            del self._hits[key]

    def _earliest_retry_after_unlocked(self, current: float) -> int:
        """Estimate seconds until the oldest active tracked entry frees capacity."""
        earliest = min(
            (timestamps[0] for timestamps in self._hits.values() if timestamps),
            default=current,
        )
        return max(1, int(self.window_seconds - (current - earliest)) + 1)

    def _evaluate_unlocked(self, client_key: str, current: float) -> tuple[bool, int]:
        """Check capacity for client_key without recording a hit (caller holds lock)."""
        cutoff = current - self.window_seconds

        bucket = self._hits.get(client_key)
        if bucket is not None:
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if not bucket:
                del self._hits[client_key]
            elif len(bucket) >= self.max_requests:
                retry_after = max(
                    1,
                    int(self.window_seconds - (current - bucket[0])) + 1,
                )
                return False, retry_after
            return True, 0

        if len(self._hits) >= self.max_tracked_ips:
            self._prune_stale_keys_unlocked(cutoff)
            if len(self._hits) >= self.max_tracked_ips:
                # Reject untracked overflow instead of evicting active/blocked buckets.
                return False, self._earliest_retry_after_unlocked(current)

        return True, 0

    def _record_unlocked(self, client_key: str, current: float) -> None:
        """Record an allowed hit for client_key (caller holds lock)."""
        self._hits[client_key].append(current)

    def check(self, client_ip: str, now: float | None = None) -> tuple[bool, int]:
        """Record request if allowed; return (allowed, retry_after_seconds)."""
        current = time.monotonic() if now is None else now
        with self._lock:
            allowed, retry_after = self._evaluate_unlocked(client_ip, current)
            if not allowed:
                return False, retry_after
            self._record_unlocked(client_ip, current)
            return True, 0

    def reset(self) -> None:
        """Clear all tracked rate-limit buckets."""
        with self._lock:
            self._hits.clear()


class AIRateLimiter:
    """Thread-safe coordinated per-IP and global sliding-window limiter for AI routes."""

    def __init__(
        self,
        *,
        per_ip_max_requests: int,
        per_ip_window_seconds: int,
        global_max_requests: int,
        global_window_seconds: int,
        max_tracked_ips: int = MAX_TRACKED_IPS,
    ) -> None:
        self.per_ip = SlidingWindowRateLimiter(
            max_requests=per_ip_max_requests,
            window_seconds=per_ip_window_seconds,
            max_tracked_ips=max_tracked_ips,
        )
        self.global_limiter = SlidingWindowRateLimiter(
            max_requests=global_max_requests,
            window_seconds=global_window_seconds,
            max_tracked_ips=1,
        )
        self._lock = threading.Lock()

    def check_with_scope(
        self,
        client_ip: str,
        now: float | None = None,
    ) -> tuple[bool, int, str | None]:
        """Atomically evaluate per-IP and global limits before recording either hit."""
        current = time.monotonic() if now is None else now
        with self._lock:
            ip_allowed, ip_retry_after = self.per_ip._evaluate_unlocked(
                client_ip, current
            )
            global_allowed, global_retry_after = (
                self.global_limiter._evaluate_unlocked(_GLOBAL_BUCKET_KEY, current)
            )
            if not ip_allowed and not global_allowed:
                if global_retry_after > ip_retry_after:
                    return False, global_retry_after, "global"
                return False, ip_retry_after, "ip"
            if not ip_allowed:
                return False, ip_retry_after, "ip"
            if not global_allowed:
                return False, global_retry_after, "global"

            self.per_ip._record_unlocked(client_ip, current)
            self.global_limiter._record_unlocked(_GLOBAL_BUCKET_KEY, current)
            return True, 0, None

    def check(self, client_ip: str, now: float | None = None) -> tuple[bool, int]:
        """Record request if allowed by both per-IP and global limits."""
        allowed, retry_after, _ = self.check_with_scope(client_ip, now=now)
        return allowed, retry_after

    def reset(self) -> None:
        """Clear both per-IP and global rate-limit buckets."""
        with self._lock:
            self.per_ip.reset()
            self.global_limiter.reset()


ai_rate_limiter = AIRateLimiter(
    per_ip_max_requests=_read_positive_int(
        "RATE_LIMIT_MAX_REQUESTS",
        DEFAULT_RATE_LIMIT_MAX_REQUESTS,
        max_value=MAX_RATE_LIMIT_MAX_REQUESTS,
    ),
    per_ip_window_seconds=_read_positive_int(
        "RATE_LIMIT_WINDOW_SECONDS",
        DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
        max_value=MAX_RATE_LIMIT_WINDOW_SECONDS,
    ),
    global_max_requests=_read_positive_int(
        "GLOBAL_RATE_LIMIT_MAX_REQUESTS",
        DEFAULT_GLOBAL_RATE_LIMIT_MAX_REQUESTS,
        max_value=MAX_GLOBAL_RATE_LIMIT_MAX_REQUESTS,
    ),
    global_window_seconds=_read_positive_int(
        "GLOBAL_RATE_LIMIT_WINDOW_SECONDS",
        DEFAULT_GLOBAL_RATE_LIMIT_WINDOW_SECONDS,
        max_value=MAX_RATE_LIMIT_WINDOW_SECONDS,
    ),
)


def enforce_ai_rate_limit(request: Request) -> None:
    """FastAPI dependency enforcing per-IP and global rate limits on AI endpoints."""
    client_ip = get_client_ip(request)
    allowed, retry_after, scope = ai_rate_limiter.check_with_scope(client_ip)
    if not allowed:
        if scope == "global":
            detail = (
                "Rate limit exceeded. Too many AI requests globally; "
                f"please wait {retry_after} seconds and try again."
            )
        else:
            detail = (
                "Rate limit exceeded. Too many AI requests from this IP; "
                f"please wait {retry_after} seconds and try again."
            )
        raise HTTPException(
            status_code=429,
            detail=detail,
            headers={"Retry-After": str(retry_after)},
        )
