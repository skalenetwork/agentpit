"""Error answers from outside the route handlers, in the contract's envelope.

The envelope itself -- `ErrorEnvelope`, `envelope()`, `error_response()` --
lives in `agentpit/api/exception_handlers.py` and is the one implementation:
flat `detail`, `code`, `message`, `retry_after` (int seconds or null), plus a
`Retry-After` header when there is something to wait for. This module only
adapts it for the operational layer (rate limits, the kill switch, /metrics),
which knows a code and a sentence and may know a float wait.

`describe()` gives MCP tool errors the code, message and `retry_after` REST
answers for the same exception, and `status_of()` the status, which sets
the level the tool error is logged at.
"""
import math
from typing import Any

from fastapi.responses import JSONResponse

from agentpit.api.exception_handlers import INTERNAL_ERROR, envelope
from agentpit.api.exception_handlers import error_response as _envelope_response
from agentpit.domain.exceptions import (
    AdminGasPausedError,
    AlreadyExistsError,
    AuthCodeRateLimitedError,
    BusinessRuleError,
    DomainError,
    FeatureDisabledError,
    GasBudgetExceededError,
    GasPriceMovedError,
    GasTopUpTimeoutError,
    IdempotencyKeyReusedError,
    InsufficientGasError,
    InvalidCredentialsError,
    NotFoundError,
    RateLimitedError,
    SettlementPendingError,
    TradingPausedError,
    TransactionInProgressError,
    TransactionPendingError,
)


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


# The status and explicit code of every DomainError handler REST registers
# (exception_handlers.py and ops/wiring.py). tests/api/test_tool_error_parity.py
# holds the two to the same answers.
_REST: dict[type[DomainError], tuple[int, str | None]] = {
    NotFoundError: (404, None),
    AlreadyExistsError: (409, None),
    InvalidCredentialsError: (401, None),
    AuthCodeRateLimitedError: (429, None),
    FeatureDisabledError: (503, None),
    GasBudgetExceededError: (429, None),
    IdempotencyKeyReusedError: (409, "idempotency_key_reused"),
    TransactionInProgressError: (409, None),
    AdminGasPausedError: (503, None),
    GasTopUpTimeoutError: (503, None),
    GasPriceMovedError: (503, None),
    TransactionPendingError: (503, None),
    InsufficientGasError: (402, None),
    BusinessRuleError: (400, None),
    RateLimitedError: (429, None),
    TradingPausedError: (503, "trading_paused"),
    SettlementPendingError: (409, "settlement_pending"),
}


def _handler(exc: DomainError) -> tuple[int, str | None] | None:
    """The REST handler's status and code for `exc`: like Starlette, the
    nearest class in the exception's MRO that has one."""
    return next((_REST[cls] for cls in type(exc).__mro__ if cls in _REST), None)


def status_of(exc: DomainError) -> int:
    """The HTTP status REST answers `exc` with: 500 when no handler takes it."""
    found = _handler(exc)
    return 500 if found is None else found[0]


def describe(exc: DomainError) -> dict[str, Any]:
    """`{code, message, retry_after}` exactly as REST answers `exc`.

    Starlette picks the handler of the nearest class in the exception's MRO,
    and so does this. One with no handler is a 500 that hides its text.
    """
    found = _handler(exc)
    if found is None:
        body = envelope(500, INTERNAL_ERROR)
    else:
        status, code = found
        if isinstance(exc, RateLimitedError):
            code = exc.code
        body = envelope(status, str(exc), code=code, retry_after=_retry_after(exc))
    return {"code": body["code"], "message": body["message"], "retry_after": body["retry_after"]}


def _retry_after(exc: DomainError) -> int | None:
    if isinstance(exc, (RateLimitedError, TradingPausedError, SettlementPendingError)):
        return retry_seconds(exc.retry_after)
    if isinstance(exc, (AuthCodeRateLimitedError, GasBudgetExceededError)):
        # Their handlers send the raw int as the header, which the envelope
        # takes only when it is all digits.
        raw = str(exc.retry_after)
        return int(raw) if raw.isdigit() else None
    return None
