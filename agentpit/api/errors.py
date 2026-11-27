"""The machine-readable error envelope.

Every error this module builds carries `code` (a stable snake_case string a
client can branch on), `message` (a sentence for people) and `retry_after` (whole seconds, also
sent as the `Retry-After` header; null when waiting is not the fix).
`detail` repeats `message`: it is what every error said before the envelope,
and existing clients read it.

The field names are the v2 API contract's (workstream J); keep them in step
with packages/contract/.
"""
import math

from fastapi.responses import JSONResponse


def error_body(code: str, message: str, retry_after: float | None = None) -> dict:
    """`retry_after` is always present, null when waiting is not the fix --
    the same shape as the contract's ErrorEnvelope (exception_handlers.py on
    the contract branch)."""
    return {
        "detail": message,
        "code": code,
        "message": message,
        "retry_after": None if retry_after is None else retry_seconds(retry_after),
    }


def retry_seconds(retry_after: float) -> int:
    """Whole seconds, rounded up and never 0: `Retry-After: 0` reads as
    "now", which is how a client ends up spinning."""
    return max(1, math.ceil(retry_after))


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
    return JSONResponse(
        status_code=status,
        content=error_body(code, message, retry_after),
        headers=all_headers or None,
    )
