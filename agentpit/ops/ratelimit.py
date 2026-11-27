"""Rate limits: token buckets in this process's memory.

Five limits, each a bucket per key (`AGENTPIT_RATE_LIMIT_*` in config.py):

=============  ===========================================  ================
scope          what                                         key
=============  ===========================================  ================
order          POST/DELETE on the order routes              the credential
mcp            POST /mcp                                    the credential
mcp_ip         POST /mcp, whatever the credential           client address
user_order     order placements, REST and MCP together      the account
ip_read        every GET/HEAD                               client address
auth_fail      401 answers to requests that carried a       client address
               credential; once spent, such requests get
               429 until it refills (not on /mcp)
=============  ===========================================  ================

"The credential" is the `X-API-Key` value or the bearer token, hashed, so
each agent key has its own bucket. `user_order` sits behind authentication
(in `OrderService.place_order`), where the account is known: it is what
catches one account spreading orders over many bearer tokens, and it is the
only one MCP's `trade` tool and REST share.

Over a limit the answer is 429 in the error envelope (`code`, `message`,
`retry_after`, plus a `Retry-After` header). In `observe` mode the request
goes through and is only counted in `agentpit_rate_limited_total`.

The state is per process. That is right for the single api process this
runs as today; the process split (track C) must move it to Postgres or
Redis before the api runs more than one worker, or each worker grants the
full limit.

Not limited: /healthz, /readyz, /metrics, CORS preflights (answered before
this middleware), and /live, which caps its own streams per address.
"""
import hashlib
import ipaddress
import logging
import os
import threading
import time
from collections import Counter, OrderedDict
from collections.abc import Callable, Iterator
from contextlib import contextmanager

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from agentpit.api.errors import error_response
from agentpit.config import Settings
from agentpit.domain.exceptions import RateLimitedError
from agentpit.ops import metrics

log = logging.getLogger(__name__)

# Bounded so a flood of distinct keys (spoofed credentials, a botnet's
# addresses) cannot grow memory without end. Evicting the least recently used
# bucket forgets a FULL-ish bucket in the common case; the worst an eviction
# does is hand one key a fresh burst.
MAX_KEYS = 100_000

ORDER_PATHS = frozenset({"/order", "/orders", "/cancel-all", "/cancel-market-orders"})
UNLIMITED_PATHS = frozenset({"/healthz", "/readyz", "/metrics", "/live"})


class Buckets:
    """Token buckets keyed by string: `rate` tokens per second, at most
    `burst` held. Thread-safe; the order path calls it from worker threads."""

    def __init__(
        self,
        rate: float,
        burst: int,
        *,
        max_keys: int = MAX_KEYS,
        clock: Callable[[], float] = time.monotonic,
    ):
        self.rate = rate
        self.burst = burst
        self._max_keys = max_keys
        self._clock = clock
        self._lock = threading.Lock()
        self._state: OrderedDict[str, tuple[float, float]] = OrderedDict()

    def _level(self, key: str, now: float) -> float:
        tokens, at = self._state.get(key, (float(self.burst), now))
        return min(float(self.burst), tokens + (now - at) * self.rate)

    def take(self, key: str, cost: float = 1.0) -> float:
        """Spend `cost` tokens. 0.0 when allowed, else the seconds until
        enough tokens are back (nothing is spent then)."""
        with self._lock:
            now = self._clock()
            tokens = self._level(key, now)
            if tokens >= cost:
                self._put(key, tokens - cost, now)
                return 0.0
            self._put(key, tokens, now)
            return (cost - tokens) / self.rate

    def peek(self, key: str, cost: float = 1.0) -> float:
        """Like `take` but spends nothing: the wait before `cost` is there."""
        with self._lock:
            if key not in self._state:
                return 0.0
            tokens = self._level(key, self._clock())
            return 0.0 if tokens >= cost else (cost - tokens) / self.rate

    def _put(self, key: str, tokens: float, now: float) -> None:
        self._state[key] = (tokens, now)
        self._state.move_to_end(key)
        while len(self._state) > self._max_keys:
            self._state.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._state.clear()

    def __contains__(self, key: str) -> bool:
        with self._lock:
            return key in self._state

    def adopt(self, key: str, other: "Buckets") -> None:
        """Move `key`'s bucket, as it stands, from `other` into this store."""
        with other._lock:
            state = other._state.pop(key, None)
        if state is None:
            return
        with self._lock:
            if key not in self._state:
                self._put(key, *state)

    def __len__(self) -> int:
        return len(self._state)


def credential_key(value: str) -> str:
    """A bucket key for a credential that never keeps the credential itself."""
    return hashlib.sha256(value.encode()).hexdigest()[:32]


class RateLimits:
    """All the buckets and their policy, one per app."""

    def __init__(self, settings: Settings, clock: Callable[[], float] = time.monotonic):
        s = settings
        self.mode = s.rate_limit_mode
        self.public_mode = s.rate_limit_public_mode
        self.order = Buckets(s.rate_limit_order_rate, s.rate_limit_order_burst, clock=clock)
        # Two stores for MCP credentials: one for tokens that have been
        # accepted at least once, one for the rest. A flood of random bearer
        # tokens fills (and evicts within) the second only, so it can never
        # push a real agent's bucket out and hand it a fresh burst.
        self.mcp = Buckets(s.rate_limit_mcp_rate, s.rate_limit_mcp_burst, clock=clock)
        self.mcp_unverified = Buckets(
            s.rate_limit_mcp_rate, s.rate_limit_mcp_burst, max_keys=10_000, clock=clock
        )
        # Every POST /mcp per address, whatever token it carries: a fresh
        # random token per request must not mean a fresh bucket per request.
        # Sized for hosted MCP clients, which reach us from a few shared
        # egress addresses on behalf of many users.
        self.mcp_ip = Buckets(s.rate_limit_mcp_ip_rate, s.rate_limit_mcp_ip_burst, clock=clock)
        self.read = Buckets(s.rate_limit_read_rate, s.rate_limit_read_burst, clock=clock)
        self.auth_fail = Buckets(
            s.rate_limit_auth_fail_rate, s.rate_limit_auth_fail_burst, clock=clock
        )
        self.user_order = Buckets(
            s.rate_limit_user_order_rate, s.rate_limit_user_order_burst, clock=clock
        )
        self.exempt = _networks(s.rate_limit_exempt_cidrs)
        # The proxies uvicorn trusts (compose sets FORWARDED_ALLOW_IPS to the
        # edge subnet). A client address INSIDE them means the real caller
        # was not recovered -- a request reaching us as the proxy or the
        # network gateway, as IPv6 through docker-proxy would. Every such
        # caller shares that one address, so one of them must not be able to
        # throttle or lock out the rest: per-address limits skip it, and
        # `agentpit_unattributed_requests_total` counts it.
        self.proxies = _networks(
            [p for p in os.environ.get("FORWARDED_ALLOW_IPS", "").split(",")
             if p.strip() and p.strip() != "*"],
            quiet=True,
        )

    def exempt_ip(self, ip: str | None) -> bool:
        if not ip or not self.exempt:
            return False
        return _in(ip, self.exempt)

    def unattributed(self, ip: str | None) -> bool:
        return bool(ip) and bool(self.proxies) and _in(ip, self.proxies)  # type: ignore[arg-type]

    def check(self, scope_name: str, buckets: Buckets, key: str, mode: str) -> float:
        """0.0 to let the request through, else seconds to tell it to wait.
        Counts every refusal; in observe mode lets it through anyway."""
        if mode == "off":
            return 0.0
        wait = buckets.take(key)
        if not wait:
            return 0.0
        metrics.RATE_LIMITED.labels(scope_name, mode).inc()
        return wait if mode == "enforce" else 0.0

    def clear(self) -> None:
        for b in (
            self.order, self.mcp, self.mcp_unverified, self.mcp_ip,
            self.read, self.auth_fail, self.user_order,
        ):
            b.clear()


def _networks(
    cidrs: list[str], *, quiet: bool = False
) -> list[ipaddress.IPv4Network | ipaddress.IPv6Network]:
    out = []
    for cidr in cidrs:
        try:
            out.append(ipaddress.ip_network(cidr.strip(), strict=False))
        except ValueError:
            if not quiet:
                log.error("AGENTPIT_RATE_LIMIT_EXEMPT_CIDRS: %r is not a network; ignored", cidr)
    return out


def _in(ip: str, nets: list) -> bool:
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return any(addr in net for net in nets)


def _header(scope: Scope, name: bytes) -> str | None:
    for key, value in scope.get("headers") or ():
        if key == name:
            return value.decode("latin-1")
    return None


def _credential(scope: Scope) -> str | None:
    api_key = _header(scope, b"x-api-key")
    if api_key:
        return api_key
    auth = _header(scope, b"authorization")
    if auth and auth[:7].lower() == "bearer " and auth[7:].strip():
        return auth[7:].strip()
    return None


def _guessable(scope: Scope) -> bool:
    """The request carries a secret that a 401 would say was wrong: an API
    key, a bearer token or the operator token."""
    return _credential(scope) is not None or bool(_header(scope, b"x-admin-token"))


_MESSAGES = {
    "order": "too many order requests for this key — slow down",
    "mcp": "too many MCP requests for this key — slow down",
    "mcp_ip": "too many MCP requests from this address — slow down",
    "ip_read": "too many requests from this address — slow down",
    "auth_fail": "too many failed authentications from this address — wait before retrying",
}


class RateLimitMiddleware:
    """Pure ASGI, so streaming responses (/live, /mcp) pass through untouched
    -- Starlette's BaseHTTPMiddleware buffers them."""

    def __init__(self, app: ASGIApp, limits: RateLimits, mcp_path: str | None = None):
        self.app = app
        self.limits = limits
        self.mcp_path = mcp_path

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or self.limits.mode == "off" and self.limits.public_mode == "off":
            await self.app(scope, receive, send)
            return
        path: str = scope.get("path", "")
        method: str = scope.get("method", "GET")
        if path in UNLIMITED_PATHS or method == "OPTIONS":
            await self.app(scope, receive, send)
            return
        client = scope.get("client")
        ip = client[0] if client else None
        limits = self.limits
        exempt = limits.exempt_ip(ip)
        if limits.unattributed(ip):
            metrics.UNATTRIBUTED.inc()
            exempt = True
        cred = _credential(scope)
        guessable = _guessable(scope)

        # /mcp is outside the 401 limit both ways. Its OAuth discovery
        # answers 401 by design, and hosted MCP clients reach us from a few
        # shared addresses, so counting those would lock every user behind
        # one egress out of MCP. /mcp has its own per-credential bucket.
        is_mcp = bool(self.mcp_path) and path == self.mcp_path
        refused: tuple[str, float] | None = None
        mcp_key: str | None = None  # an unverified MCP credential to promote if accepted
        if guessable and ip and not exempt and not is_mcp and limits.mode != "off":
            wait = limits.auth_fail.peek(ip)
            if wait:
                metrics.RATE_LIMITED.labels("auth_fail", limits.mode).inc()
                if limits.mode == "enforce":
                    refused = ("auth_fail", wait)
        if refused is None:
            if path in ORDER_PATHS and method in ("POST", "DELETE") and cred is not None:
                wait = limits.check("order", limits.order, credential_key(cred), limits.mode)
                refused = ("order", wait) if wait else None
            elif is_mcp and method == "POST":
                if ip and not exempt:
                    wait = limits.check("mcp_ip", limits.mcp_ip, ip, limits.mode)
                    refused = ("mcp_ip", wait) if wait else None
                if refused is None and cred is not None:
                    key = credential_key(cred)
                    store = limits.mcp if key in limits.mcp else limits.mcp_unverified
                    wait = limits.check("mcp", store, key, limits.mode)
                    refused = ("mcp", wait) if wait else None
                    if refused is None and store is limits.mcp_unverified:
                        mcp_key = key
            # Every read counts per address, credential or not: public reads
            # never check a credential, so a junk X-API-Key must not buy a
            # way around this limit.
            elif method in ("GET", "HEAD") and ip and not exempt:
                wait = limits.check("ip_read", limits.read, ip, limits.public_mode)
                refused = ("ip_read", wait) if wait else None

        if refused is not None:
            scope_name, wait = refused
            log.info("rate limit %s refused %s %s", scope_name, method, path)
            response = error_response(
                429, "rate_limited", _MESSAGES[scope_name], retry_after=wait
            )
            await response(scope, receive, send)
            return

        # Only a 401 to a request that CARRIED a credential is a failed
        # guess; one without is a client asking what auth to use.
        if mcp_key is not None:
            async def promote_on_success(message: Message) -> None:
                if message["type"] == "http.response.start" and message["status"] < 400:
                    limits.mcp.adopt(mcp_key, limits.mcp_unverified)
                await send(message)

            await self.app(scope, receive, promote_on_success)
            return

        if ip is None or exempt or is_mcp or not guessable or limits.mode == "off":
            await self.app(scope, receive, send)
            return

        async def watch_401(message: Message) -> None:
            if message["type"] == "http.response.start" and message["status"] == 401:
                limits.auth_fail.take(ip)
            await send(message)

        await self.app(scope, receive, watch_401)


# --- order admission: in-flight cap and per-account rate --------------------

_inflight: Counter[str] = Counter()
_inflight_lock = threading.Lock()
_user_buckets: dict[tuple[float, int], Buckets] = {}
_limits: RateLimits | None = None


def install(limits: RateLimits | None) -> None:
    """Make `limits` the one `order_admission` uses (set by create_app)."""
    global _limits
    _limits = limits


def _user_bucket(settings: Settings) -> tuple[Buckets, str]:
    if _limits is not None:
        return _limits.user_order, _limits.mode
    key = (settings.rate_limit_user_order_rate, settings.rate_limit_user_order_burst)
    with _inflight_lock:
        bucket = _user_buckets.get(key)
        if bucket is None:
            bucket = _user_buckets[key] = Buckets(*key)
    return bucket, settings.rate_limit_mode


@contextmanager
def order_admission(user_id: str, settings: Settings) -> Iterator[None]:
    """Hold one of the account's in-flight order slots while the order is
    placed, after spending one token of its order rate.

    Raises `RateLimitedError` (429) when the account is over its rate, or
    already has `max_inflight_orders_per_user` orders being placed -- most
    often a bot firing in parallel while settlement is slow.
    """
    bucket, mode = _user_bucket(settings)
    if mode != "off":
        wait = bucket.take(user_id)
        if wait:
            metrics.RATE_LIMITED.labels("user_order", mode).inc()
            if mode == "enforce":
                raise RateLimitedError(
                    "rate_limited",
                    "too many orders for this account — slow down",
                    wait,
                )
    cap = settings.max_inflight_orders_per_user
    with _inflight_lock:
        if cap and _inflight[user_id] >= cap:
            metrics.INFLIGHT_ORDER_REFUSED.inc()
            raise RateLimitedError(
                "too_many_inflight_orders",
                f"this account already has {cap} orders in flight; wait for one "
                "to answer before sending another",
                1,
            )
        _inflight[user_id] += 1
    try:
        yield
    finally:
        with _inflight_lock:
            _inflight[user_id] -= 1
            if _inflight[user_id] <= 0:
                del _inflight[user_id]


def inflight(user_id: str) -> int:
    with _inflight_lock:
        return _inflight[user_id]


def reset_order_admission() -> None:
    with _inflight_lock:
        _inflight.clear()
        _user_buckets.clear()
    if _limits is not None:
        _limits.user_order.clear()
