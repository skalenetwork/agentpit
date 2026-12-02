"""Error reporting to Sentry, opt-in: nothing happens unless SENTRY_DSN is set.

What leaves the box is scrubbed first. Requests here carry long-lived
secrets -- `X-API-Key` never expires -- and the custodial design means a
leaked key is a drained account, so `before_send` drops every credential
header, cookies and request bodies (an order body is harmless, but a
sign-in body holds a one-time code), stack-frame locals are never sent
(a local named `key` may hold a custodial private key), and
`send_default_pii` stays off.

Every event is tagged with the request id, so a Sentry issue leads straight
to the matching JSON log lines.
"""
import logging

from agentpit.config import Settings
from agentpit.ops import logs

log = logging.getLogger(__name__)

SCRUBBED_HEADERS = frozenset(
    {"authorization", "x-api-key", "cookie", "set-cookie", "x-admin-token", "proxy-authorization"}
)
_FILTERED = "[Filtered]"


def _drop_frame_vars(event: dict) -> None:
    """Belt and braces with include_local_variables=False: no frame of any
    exception or thread in the event carries its locals."""
    for section in ("exception", "threads"):
        for item in (event.get(section) or {}).get("values") or []:
            for frame in (item.get("stacktrace") or {}).get("frames") or []:
                frame.pop("vars", None)


def scrub(event: dict, _hint: dict | None = None) -> dict:
    _drop_frame_vars(event)
    request = event.get("request")
    if isinstance(request, dict):
        headers = request.get("headers")
        if isinstance(headers, dict):
            request["headers"] = {
                k: (_FILTERED if k.lower() in SCRUBBED_HEADERS or "token" in k.lower() else v)
                for k, v in headers.items()
            }
        request.pop("cookies", None)
        if "data" in request:
            request["data"] = _FILTERED
        qs = request.get("query_string")
        if isinstance(qs, str) and ("key" in qs.lower() or "token" in qs.lower()):
            request["query_string"] = _FILTERED
    rid = logs.request_id.get()
    if rid:
        event.setdefault("tags", {})["request_id"] = rid
    return event


def init(settings: Settings, release: str | None = None) -> bool:
    """Start the SDK when configured. True when it is running."""
    dsn = settings.sentry_dsn.strip()
    if not dsn:
        return False
    try:
        import sentry_sdk
        from sentry_sdk.integrations.logging import LoggingIntegration
    except ImportError:
        log.error("SENTRY_DSN is set but sentry-sdk is not installed; errors are not reported")
        return False
    try:
        _start(sentry_sdk, LoggingIntegration, settings, dsn, release)
    except Exception as exc:
        # A malformed DSN raises here, inside create_app: crashing would
        # crash-loop the api and take /order down over an error reporter.
        log.error("Sentry is OFF: SENTRY_DSN is not usable (%s)", type(exc).__name__)
        return False
    log.info("Sentry error reporting on (environment=%s)", settings.sentry_environment)
    return True


def _start(sentry_sdk, LoggingIntegration, settings: Settings, dsn: str, release: str | None) -> None:
    sentry_sdk.init(
        dsn=dsn,
        environment=settings.sentry_environment,
        release=release,
        traces_sample_rate=settings.sentry_traces_sample_rate,
        send_default_pii=False,
        # Stack-frame locals hold API keys and custodial private keys under
        # names no scrubber can guess (`key`, `row`, `user`): never send them.
        include_local_variables=False,
        max_request_body_size="never",
        before_send=scrub,
        # ERROR log lines become events (the background loops report their
        # failures by logging, not raising); INFO and up ride along as
        # breadcrumbs.
        integrations=[LoggingIntegration(level=logging.INFO, event_level=logging.ERROR)],
    )
