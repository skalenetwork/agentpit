"""Everything operational, attached to the app in one call each.

`install` adds the middleware stack, the error handlers, the health and
metrics routes and the shared state; `start_background` starts the health
probe and the drain hook from the lifespan. app.py calls the two and nothing
else here, so the operational layer stays out of the way of the routes.

Middleware order, outermost first (Starlette runs the LAST added first):

    RequestContext  request id, metrics, access log, security headers
      CORS          preflights answered here; every response, 429s
                    included, gets its CORS headers
        RateLimit   may answer 429 before the app sees the request
          app       app.py adds its own layers here, outermost first:
                    UnhandledError (a bug becomes the 500 envelope,
                    agentpit/ops/errors.py), the snapshot fast path and
                    the HTTP cache
"""
import asyncio
import logging
from collections.abc import Callable

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from agentpit.api.errors import error_response
from agentpit.api.routes import health
from agentpit.config import Settings
from agentpit.domain.exceptions import (
    RateLimitedError,
    SettlementPendingError,
    TradingPausedError,
)
from agentpit.ops import lifecycle, ratelimit
from agentpit.ops.health import HealthProbe
from agentpit.ops.http import RequestContextMiddleware
from agentpit.ops.ratelimit import RateLimitMiddleware, RateLimits

log = logging.getLogger(__name__)

# What browsers may send cross-origin. The console sends Accept, Content-Type
# and Authorization; the rest are for browser-side agents (X-API-Key), MCP
# clients and SSE reconnects. A header missing here fails only in browsers,
# and only at the preflight, so add it here when a client needs one.
CORS_HEADERS = [
    "Accept",
    "Authorization",
    "Content-Type",
    "If-None-Match",
    "Last-Event-ID",
    "Mcp-Method",
    "Mcp-Name",
    "Mcp-Protocol-Version",
    "Mcp-Session-Id",
    "X-API-Key",
    "X-Request-ID",
]
CORS_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
# Readable by browser code: the request id (for bug reports), how long a 429
# or 503 says to wait, and the snapshot layer's freshness and validator
# (ETag, X-As-Of; the contract branch's snapshot responses), and where a
# request's time went (Server-Timing, agentpit/ops/timing.py).
CORS_EXPOSE = ["X-Request-ID", "Retry-After", "ETag", "X-As-Of", "Server-Timing"]


async def _rate_limited(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RateLimitedError)
    log.info("%s: %s", exc.code, exc)
    return error_response(429, exc.code, str(exc), retry_after=exc.retry_after)


async def _trading_paused(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, TradingPausedError)
    log.warning("feed kill switch refused an order")
    return error_response(503, "trading_paused", str(exc), retry_after=exc.retry_after)


async def _settlement_pending(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, SettlementPendingError)
    log.info("order waited on a fill still settling")
    return error_response(409, "settlement_pending", str(exc), retry_after=exc.retry_after)


def install(
    app: FastAPI,
    settings: Settings,
    *,
    db=None,
    admin=None,
    mcp_path: str | None = None,
) -> HealthProbe:
    probe = HealthProbe(settings, db, admin)
    limits = RateLimits(settings)
    app.state.health_probe = probe
    app.state.rate_limits = limits
    app.state.metrics_token = settings.metrics_token.strip()
    ratelimit.install(limits)

    app.add_exception_handler(RateLimitedError, _rate_limited)
    app.add_exception_handler(TradingPausedError, _trading_paused)
    app.add_exception_handler(SettlementPendingError, _settlement_pending)
    app.include_router(health.router)

    app.add_middleware(RateLimitMiddleware, limits=limits, mcp_path=mcp_path)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=CORS_METHODS,
        allow_headers=CORS_HEADERS,
        expose_headers=CORS_EXPOSE,
        # Two hours, the most Chromium honours (Firefox allows a day): a
        # console session preflights each URL once instead of every 10 min.
        max_age=7200,
    )
    app.add_middleware(RequestContextMiddleware)
    return probe


def start_background(probe: HealthProbe, settings: Settings) -> tuple[asyncio.Task, Callable[[], None]]:
    """From the lifespan startup: the drain hook and the probe loop.
    Returns the probe task and the hook's undo."""
    lifecycle.reset()
    restore = lifecycle.install_drain_hook(settings.shutdown_deadline_seconds)
    task = asyncio.create_task(probe.run(), name="health probe")
    return task, restore


def mark_started() -> None:
    lifecycle.mark_ready()
