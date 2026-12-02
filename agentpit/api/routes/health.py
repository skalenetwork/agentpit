"""GET /healthz, GET /readyz, GET /metrics. See agentpit/ops/health.py."""
import hmac
import ipaddress

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response

from agentpit.api.errors import error_response
from agentpit.ops import lifecycle, metrics
from agentpit.ops.health import HealthProbe

router = APIRouter(tags=["system"])

_NO_STORE = {"Cache-Control": "no-store"}


@router.get("/healthz", include_in_schema=False)
async def healthz() -> JSONResponse:
    """Liveness: the process is up and its event loop answers. No I/O.

    `async` on purpose, like the two below: a sync route runs in the thread
    pool, and a pool exhausted by slow orders is exactly when these must
    still answer."""
    return JSONResponse(
        {"status": "ok", "draining": lifecycle.draining()}, headers=_NO_STORE
    )


@router.get("/readyz", include_in_schema=False)
async def readyz(request: Request) -> JSONResponse:
    """Readiness from the background probe's cache. 503 only when the
    process should get no traffic: starting, draining, or no database."""
    probe: HealthProbe | None = getattr(request.app.state, "health_probe", None)
    if probe is None:
        return JSONResponse(
            {"status": "fail", "ready": False, "reasons": ["no probe"]},
            status_code=503,
            headers=_NO_STORE,
        )
    ready, body = probe.report()
    return JSONResponse(body, status_code=200 if ready else 503, headers=_NO_STORE)


def _private_direct(request: Request) -> bool:
    """A caller on a private or loopback address that came straight here,
    not through a proxy: Prometheus on the compose network. A request Caddy
    forwarded carries X-Forwarded-For whatever its client address became."""
    if request.headers.get("x-forwarded-for") or request.headers.get("forwarded"):
        return False
    host = request.client.host if request.client else ""
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        # Not an address: only Starlette's TestClient sends a bare name.
        return host == "testclient"
    return addr.is_private or addr.is_loopback


@router.get("/metrics", include_in_schema=False)
async def prometheus(request: Request) -> Response:
    token = getattr(request.app.state, "metrics_token", "")
    if token:
        sent = request.headers.get("authorization", "")
        if not hmac.compare_digest(sent.encode(), f"Bearer {token}".encode()):
            return error_response(404, "not_found", "Not Found")
    elif not _private_direct(request):
        return error_response(404, "not_found", "Not Found")
    probe: HealthProbe | None = getattr(request.app.state, "health_probe", None)
    if probe is not None:
        probe.export_probe_age()
    body, content_type = metrics.render()
    return Response(body, media_type=content_type, headers=_NO_STORE)
