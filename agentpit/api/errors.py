"""Error answers from outside the route handlers, in the contract's envelope.

The envelope itself -- `ErrorEnvelope`, `envelope()`, `error_response()` --
lives in `agentpit/api/exception_handlers.py` and is the one implementation:
flat `detail`, `code`, `message`, `retry_after` (int seconds or null), plus a
`Retry-After` header when there is something to wait for. This module only
adapts it for the operational layer (rate limits, the kill switch, /metrics),
which knows a code and a sentence and may know a float wait.
"""
import math

from fastapi.responses import JSONResponse

from agentpit.api.exception_handlers import envelope
from agentpit.api.exception_handlers import error_response as _envelope_response


def retry_seconds(retry_after: float) -> int:
    """Whole seconds, rounded up and never 0: `Retry-After: 0` reads as
    "now", which is how a client ends up spinning."""
    return max(1, math.ceil(retry_after))


def error_body(code: str, message: str, retry_after: float | None = None) -> dict:
    return envelope(
        0, message, code=code,
        retry_after=None if retry_after is None else retry_seconds(retry_after),
    )


def error_response(
    status: int,
    code: str,
    message: str,
    *,
    retry_after: float | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    all_headers = dict(headers or {})
    if retry_after is not None:
        all_headers["Retry-After"] = str(retry_seconds(retry_after))
    return _envelope_response(status, message, code=code, headers=all_headers or None)
