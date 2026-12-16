"""The outermost request middleware: request id, metrics, access log, headers.

Pure ASGI rather than Starlette's BaseHTTPMiddleware, which buffers a
streaming body -- /live is an SSE stream and /mcp may stream.

Request id
    Taken from the caller's `X-Request-ID` when it is a sane token (so a
    trace can start at Caddy or a client), otherwise generated. It is set in
    the logging context for the whole request and echoed in the response's
    `X-Request-ID`, which CORS exposes to browsers.

Metrics
    Latency to the response start, by route TEMPLATE (read from the scope
    after routing), method and status class. 5xx counted separately, and
    every 4xx and 5xx by route and error code.

Access log
    One line per request (`logger=agentpit.access`), replacing uvicorn's
    access log, carrying the request id, route, status and duration; on an
    error also the envelope's `code`, and `exception.type` when the error
    boundary caught one. An MCP tool call answers 200 even when it fails, so
    its line names the tool (`mcp_tool`) and carries the call's own `code`,
    `ok` included. INFO, or WARNING for a 5xx -- never ERROR: a bug's
    ERROR line comes from the boundary (agentpit/ops/errors.py), so each
    failure is counted once. Probes (/healthz, /readyz, /metrics) are not
    logged.

Server-Timing
    Where the request's time went (agentpit/ops/timing.py): total, the wait
    before the handler, database pool and query time, the snapshot outcome.

Security headers
    On every response: nosniff, no referrer, no framing, HSTS (the .dev TLD
    is HSTS-preloaded anyway), and a CSP that forbids everything for the
    JSON and image responses this API serves. HTML responses (FastAPI's
    /docs and /redoc) get no CSP; card.html is rasterised server-side.
"""
import logging
import re
import secrets
import time

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from agentpit.ops import errors, logs, metrics, timing

access_log = logging.getLogger("agentpit.access")

_REQUEST_ID = re.compile(r"^[A-Za-z0-9._:-]{8,128}$")
QUIET_PATHS = frozenset({"/healthz", "/readyz", "/metrics"})
# The method label is one of these or OTHER: a raw method token from the
# request line would let any client mint new metric series.
METHODS = frozenset({"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"})

SECURITY_HEADERS: list[tuple[bytes, bytes]] = [
    (b"x-content-type-options", b"nosniff"),
    (b"referrer-policy", b"no-referrer"),
    (b"x-frame-options", b"DENY"),
    (b"strict-transport-security", b"max-age=63072000; includeSubDomains"),
    (b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'"),
    (b"cross-origin-opener-policy", b"same-origin"),
]


def new_request_id() -> str:
    return secrets.token_hex(12)


def _incoming_id(scope: Scope) -> str | None:
    for key, value in scope.get("headers") or ():
        if key == b"x-request-id":
            candidate = value.decode("latin-1")
            return candidate if _REQUEST_ID.match(candidate) else None
    return None


def route_label(scope: Scope) -> str:
    route = scope.get("route")
    path = getattr(route, "path", None)
    if isinstance(path, str) and path:
        return path
    # A plain Starlette Route (/mcp, its icons and metadata) sets only
    # `endpoint`; those routes have fixed paths, so the path is a template.
    if scope.get("endpoint") is not None:
        return scope.get("path", "unmatched")
    return "unmatched"


class RequestContextMiddleware:
    def __init__(self, app: ASGIApp, *, security_headers: bool = True):
        self.app = app
        self.security_headers = security_headers

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        rid = _incoming_id(scope) or new_request_id()
        token = logs.request_id.set(rid)
        timings = timing.Timings()
        timings_token = timing.current.set(timings)
        scope.setdefault("state", {})["request_id"] = rid
        started = time.perf_counter()
        status_holder: dict[str, float | int] = {}
        metrics.IN_FLIGHT.inc()

        async def send_wrapper(message: Message) -> None:
            if message["type"] == "http.response.start":
                status_holder["status"] = message["status"]
                status_holder["ttfb"] = time.perf_counter() - started
                headers = list(message.get("headers") or [])
                present = {k.lower() for k, _ in headers}
                headers.append((b"x-request-id", rid.encode()))
                if b"server-timing" not in present:
                    headers.append((b"server-timing", timings.header().encode()))
                if self.security_headers:
                    html = any(
                        k.lower() == b"content-type" and v.lower().startswith(b"text/html")
                        for k, v in headers
                    )
                    headers.extend(
                        h for h in SECURITY_HEADERS
                        if h[0] not in present
                        # FastAPI's /docs and /redoc are HTML loading their
                        # UI from a CDN: the API's deny-all CSP blanks them.
                        and not (html and h[0] == b"content-security-policy")
                    )
                message = {**message, "headers": headers}
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        except Exception as exc:
            status_holder.setdefault("status", 500)
            if timings.exception_type is None:
                # Raised outside the error boundary, by a middleware around
                # it: Starlette's last-resort handler answers it with the
                # same 500 envelope, after this line is written.
                timings.exception_type = errors.type_name(exc)
                timings.code = timings.code or "internal_error"
            raise
        finally:
            metrics.IN_FLIGHT.dec()
            self._record(scope, started, status_holder, timings)
            timing.current.reset(timings_token)
            logs.request_id.reset(token)

    @staticmethod
    def _record(scope: Scope, started: float, holder: dict, timings: timing.Timings) -> None:
        status = int(holder.get("status", 500))
        route = route_label(scope)
        method = scope.get("method", "GET")
        if method not in METHODS:
            method = "OTHER"
        elapsed = float(holder.get("ttfb", time.perf_counter() - started))
        metrics.LATENCY.labels(route, method).observe(elapsed)
        metrics.REQUESTS.labels(route, method, f"{status // 100}xx").inc()
        if status >= 500:
            metrics.SERVER_ERRORS.labels(route).inc()
        code = None
        if status >= 400:
            # Answers that skipped the envelope (a refused CORS preflight)
            # still get a code, from a fixed set like ours.
            code = timings.code or f"http_{status}"
            metrics.HTTP_ERROR_RESPONSES.labels(route, code).inc()
        path = scope.get("path", "")
        if path in QUIET_PATHS:
            return
        client = scope.get("client")
        extra = {
            "http_method": method,
            "path": path,
            "route": route,
            "status": status,
            "duration_ms": round(elapsed * 1000, 1),
            "client_ip": client[0] if client else None,
        }
        if timings.mcp_tool is not None:
            extra["mcp_tool"] = timings.mcp_tool
            # Under a 2xx the call's own outcome; a 4xx/5xx keeps its code.
            code = code or timings.mcp_code
        if code:
            extra["code"] = code
        if timings.exception_type:
            extra["exception.type"] = timings.exception_type
        access_log.log(
            logging.WARNING if status >= 500 else logging.INFO,
            "%s %s %d %.1fms",
            method,
            path,
            status,
            elapsed * 1000,
            extra=extra,
        )
