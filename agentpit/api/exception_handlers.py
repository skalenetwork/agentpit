import logging
from http import HTTPStatus
from typing import Any

import psycopg.errors
from fastapi import FastAPI, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.utils import is_body_allowed_for_status_code
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException

from agentpit.auth.workos_client import (
    WorkOsError,
    WorkOsRateLimitedError,
    WorkOsUnavailableError,
)
from agentpit.domain.exceptions import (
    AdminGasPausedError,
    AlreadyExistsError,
    AuthCodeRateLimitedError,
    BusinessRuleError,
    FeatureDisabledError,
    GasBudgetExceededError,
    GasPriceMovedError,
    GasTopUpTimeoutError,
    IdempotencyKeyReusedError,
    InsufficientGasError,
    InvalidCredentialsError,
    NotFoundError,
    TransactionInProgressError,
    TransactionPendingError,
)
from agentpit.ops import errors, logs, timing

log = logging.getLogger(__name__)


class ErrorEnvelope(BaseModel):
    """Every JSON error the API answers.

    `detail` is what it always was -- a sentence, or for a 422 the list of
    what was wrong -- and stays for the clients that read it. `code` is a
    stable machine-readable slug, `message` one human sentence, and
    `retry_after` the seconds to wait before retrying when that is known
    (also the `Retry-After` header), else null."""

    detail: Any
    code: str
    message: str
    retry_after: int | None = None


#: The code for a status when a handler names none. Stable: clients branch on it.
CODES = {
    400: "bad_request",
    401: "unauthorized",
    402: "insufficient_gas",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    413: "payload_too_large",
    422: "validation_error",
    429: "rate_limited",
    500: "internal_error",
    502: "bad_gateway",
    503: "unavailable",
    504: "timeout",
}

# Shared with the MCP tool errors, which answer in the same words.
INTERNAL_ERROR = "Internal Server Error"
DB_TIMEOUT = "the database took too long to answer"


def _message(status: int, detail: Any) -> str:
    if isinstance(detail, str) and detail:
        return detail
    if isinstance(detail, list) and detail:
        parts = [
            f"{'.'.join(str(p) for p in e.get('loc', ()) if p != 'body') or 'request'}: {e.get('msg', 'invalid')}"
            for e in detail[:3]
            if isinstance(e, dict)
        ]
        return "; ".join(parts) or "the request is invalid"
    try:
        return HTTPStatus(status).phrase
    except ValueError:
        return "error"


def validation_message(errors: list[Any]) -> str:
    """The 422's `message` for pydantic errors: field and reason only, never
    the rejected value, which is the caller's own data."""
    return _message(422, [{"loc": e.get("loc", ()), "msg": e.get("msg", "invalid")} for e in errors])


def envelope(status: int, detail: Any, *, code: str | None = None, retry_after: int | None = None) -> dict[str, Any]:
    return {
        "detail": detail,
        "code": code or CODES.get(status, f"http_{status}"),
        "message": _message(status, detail),
        "retry_after": retry_after,
    }


def error_response(
    status: int, detail: Any, *, code: str | None = None, headers: dict[str, str] | None = None
) -> JSONResponse:
    """The envelope as a response. Every error answer goes through here, so
    this is also where the request's access line learns the code."""
    retry = (headers or {}).get("Retry-After", "")
    retry_after = int(retry) if retry.isdigit() else None
    body = envelope(status, detail, code=code, retry_after=retry_after)
    holder = timing.current.get()
    if holder is not None:
        holder.code = body["code"]
    return JSONResponse(status_code=status, content=body, headers=headers)


def internal_error() -> JSONResponse:
    """The 500 for a bug: the envelope, and nothing about the error itself."""
    return error_response(500, INTERNAL_ERROR)

# A 422 names what was wrong, not what was sent: FastAPI's default handler
# copies each offending value back (`input`), so a large invalid body came
# back as a response of the same size. Twenty errors is plenty to fix a request.
_MAX_VALIDATION_ERRORS = 20


def _warn_503(what: str):
    """A handler that logs `what` at WARNING and answers 503 with the detail."""

    async def handler(_: Request, exc: Exception) -> JSONResponse:
        log.warning("%s: %s", what, exc)
        return error_response(503, str(exc))

    return handler


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(StarletteHTTPException)
    async def _http_exception(_: Request, exc: StarletteHTTPException) -> Response:
        """FastAPI's own handler in the envelope: same status, detail and
        headers (a 401's WWW-Authenticate, a 405's Allow)."""
        headers = getattr(exc, "headers", None)
        if not is_body_allowed_for_status_code(exc.status_code):
            return Response(status_code=exc.status_code, headers=headers)
        return error_response(exc.status_code, exc.detail, headers=headers)

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception) -> JSONResponse:
        """The last resort, in Starlette's outermost layer.

        A bug in a route is answered and logged by `UnhandledErrorMiddleware`
        (agentpit/ops/errors.py), further in. What gets out here either failed
        after its response started, which that middleware has already logged,
        or was raised by a middleware outside it, which is logged here, once,
        with the request id. This answer goes out without the CORS and
        request-id headers: those layers are inside this one. Starlette
        re-raises afterwards, and the server's own retelling is filtered."""
        if not errors.is_logged(exc):
            token = logs.request_id.set(getattr(request.state, "request_id", None))
            try:
                errors.report("http", exc, http_method=request.method, path=request.url.path)
            finally:
                logs.request_id.reset(token)
        return internal_error()

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        errors = [
            {k: v for k, v in error.items() if k not in ("input", "url")}
            for error in exc.errors()[:_MAX_VALIDATION_ERRORS]
        ]
        return error_response(422, jsonable_encoder(errors))

    @app.exception_handler(NotFoundError)
    async def _not_found(_: Request, exc: NotFoundError) -> JSONResponse:
        return error_response(404, str(exc))

    @app.exception_handler(AlreadyExistsError)
    async def _already_exists(_: Request, exc: AlreadyExistsError) -> JSONResponse:
        return error_response(409, str(exc))

    @app.exception_handler(InvalidCredentialsError)
    async def _invalid_creds(_: Request, exc: InvalidCredentialsError) -> JSONResponse:
        return error_response(401, str(exc))

    @app.exception_handler(AuthCodeRateLimitedError)
    async def _auth_code_rate_limited(
        _: Request, exc: AuthCodeRateLimitedError
    ) -> JSONResponse:
        """Our own ceiling on `POST /auth/code`, not WorkOS's.

        Same status and deliberately the same wording as the WorkOS rate-limit
        handler below, so a caller cannot tell whose ceiling they hit. INFO, not
        WARNING: a limiter refusing a request is the limiter working.
        """
        log.info("auth-code rate limit refused a request: %s", exc)
        return error_response(429, str(exc), headers={"Retry-After": str(exc.retry_after)})

    @app.exception_handler(FeatureDisabledError)
    async def _feature_disabled(_: Request, exc: FeatureDisabledError) -> JSONResponse:
        return error_response(503, str(exc))

    @app.exception_handler(GasBudgetExceededError)
    async def _gas_budget(_: Request, exc: GasBudgetExceededError) -> JSONResponse:
        """A per-account limiter working, so INFO -- same as the auth-code limit."""
        log.info("daily gas budget refused a request: %s", exc)
        return error_response(429, str(exc), headers={"Retry-After": str(exc.retry_after)})

    @app.exception_handler(IdempotencyKeyReusedError)
    async def _idempotency_key_reused(_: Request, exc: IdempotencyKeyReusedError) -> JSONResponse:
        return error_response(409, str(exc), code="idempotency_key_reused")

    @app.exception_handler(TransactionInProgressError)
    async def _transaction_in_progress(
        _: Request, exc: TransactionInProgressError
    ) -> JSONResponse:
        """The per-account transaction lock is held: a second claim, split or
        merge while one is still being sent. The lock working, so INFO."""
        log.info("per-account transaction lock refused a request: %s", exc)
        return error_response(409, str(exc))

    @app.exception_handler(AdminGasPausedError)
    async def _admin_gas_paused(_: Request, exc: AdminGasPausedError) -> JSONResponse:
        """Our wallet is low: an outage on our side, so 503 and WARNING."""
        log.warning("admin gas breaker refused a request: %s", exc)
        return error_response(503, str(exc))

    # A user transaction refused or left unconfirmed by congestion on our side:
    # nothing the caller did is wrong, so 503 and WARNING, like the breaker.
    # The pending one's detail tells the caller not to repeat it.
    for exc_type, what in (
        (GasTopUpTimeoutError, "gas top-up timed out, a request was refused"),
        (GasPriceMovedError, "the gas price moved twice, a request was refused"),
        (TransactionPendingError, "a user transaction's outcome is unknown"),
    ):
        app.add_exception_handler(exc_type, _warn_503(what))

    @app.exception_handler(psycopg.errors.QueryCanceled)
    async def _query_cancelled(
        request: Request, exc: psycopg.errors.QueryCanceled
    ) -> JSONResponse:
        """A statement hit the pool's statement_timeout (or was cancelled).
        WARNING with the route, so a timeout that is too tight for real
        traffic shows up in the logs."""
        log.warning(
            "query cancelled on %s %s: %s", request.method, request.url.path, exc
        )
        return error_response(503, DB_TIMEOUT, code="db_timeout")

    # Registered ahead of the generic BusinessRuleError handler below it, but
    # order doesn't actually matter to Starlette's lookup -- it walks the
    # raised exception's own MRO and matches the most specific registered
    # type first, so `InsufficientGasError` (a `BusinessRuleError` subclass)
    # always wins over the catch-all regardless of registration order.
    @app.exception_handler(InsufficientGasError)
    async def _insufficient_gas(
        _: Request, exc: InsufficientGasError
    ) -> JSONResponse:
        return error_response(402, str(exc))

    @app.exception_handler(BusinessRuleError)
    async def _business_rule(_: Request, exc: BusinessRuleError) -> JSONResponse:
        return error_response(400, str(exc))

    # Registered before its base class for readability only; as with
    # `InsufficientGasError` above, Starlette walks the raised exception's MRO
    # and the subclass wins whatever the order.
    @app.exception_handler(WorkOsUnavailableError)
    async def _workos_unreachable(
        _: Request, exc: WorkOsUnavailableError
    ) -> JSONResponse:
        """WorkOS was never reached: our outage, not the caller's typo.

        Split out of the 401 below because collapsing the two was wrong twice
        over. On POST /auth/code the caller asked to be SENT a code and was not
        -- telling them to request a new one loops forever. And a total sign-in
        outage reported as 4xx is invisible to status-code monitoring, which is
        the one signal that would page anybody; 503 is the same answer the
        unconfigured deployment gives, and means the same thing to a client.
        ERROR, not WARNING: nothing the caller did can fix this.
        """
        log.error("WorkOS is unreachable: %s", exc)
        return error_response(503, "sign-in is temporarily unavailable — try again")

    @app.exception_handler(WorkOsRateLimitedError)
    async def _workos_rate_limited(
        _: Request, exc: WorkOsRateLimitedError
    ) -> JSONResponse:
        """We asked WorkOS too often. Not the caller's typo, not our outage.

        Starlette walks the raised exception's MRO and matches the most
        specific registered type, so this wins over the `WorkOsError` handler
        below regardless of registration order -- the same mechanism
        `InsufficientGasError` relies on.

        WARNING, not ERROR: a rate limit is a working system saying no.
        """
        log.warning("WorkOS rate limited a request: %s", exc)
        return error_response(429, "too many attempts — wait a moment and try again")

    @app.exception_handler(WorkOsError)
    async def _workos_refused(_: Request, exc: WorkOsError) -> JSONResponse:
        """A failed sign-in, not a failed server.

        `WorkOsError` is deliberately one type for every WorkOS failure, so
        everything WorkOS actively refused -- a mistyped code, an expired one,
        a rejected refresh token -- arrives here together. 401 is right for all
        of them, and without this handler the exception is a `RuntimeError`
        that falls through to a 500, turning a six-digit typo into "agentpit is
        broken". The one case that is NOT a refusal, never reaching WorkOS at
        all, is `WorkOsUnavailableError` above.

        Handled here rather than by making `WorkOsError` a subclass of
        `InvalidCredentialsError`: its message must not become the response
        `detail`.
        That message names the WorkOS endpoint and quotes the (redacted)
        response body -- diagnostics for us, noise for whoever fat-fingered a
        digit -- so it is logged instead.
        """
        log.warning("WorkOS refused a request: %s", exc)
        return error_response(401, "could not sign you in — request a new code")
