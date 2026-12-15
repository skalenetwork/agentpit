"""Unexpected errors: answered, logged and counted exactly once.

An unexpected exception -- a bug -- is logged with its traceback in exactly
one place: the boundary of whatever was running when it escaped.

    http      `UnhandledErrorMiddleware`, below, for a request
    mcp       `_classify` (agentpit/api/mcp_server.py), for a tool call;
              it answers internal_error and logs the cause under the
              SDK's wrapper, so the line names the real exception type
    thread    `thread_excepthook`, for a thread whose target raised
    process   `process_excepthook`, for the main thread dying of one

The counter's label set also holds loop and task, for the background
loops, so their series exist before anything counts them.

Each boundary calls `report`: one ERROR line (`msg="unhandled error"`, the
traceback, `exception.type`, the request id when there is one), one
increment of `agentpit_unhandled_errors_total{boundary}`, and a mark on the
exception. Code below a boundary either handles an error or re-raises it,
never both.

The mark keeps it to one line. A response that fails after it started
cannot become a 500, so the middleware logs the exception and re-raises it,
and the server then logs it again ("Exception in ASGI application").
`LogOnceFilter`, on every log handler, drops such retellings from uvicorn
and asyncio, so they are neither written nor counted.
"""
import logging
import sys
import threading
from collections.abc import Callable
from types import TracebackType

from starlette.requests import ClientDisconnect
from starlette.responses import Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from agentpit.ops import metrics, timing

log = logging.getLogger(__name__)

_MARK = "_agentpit_logged"
#: Loggers that tell an exception again after a boundary already did:
#: uvicorn's "Exception in ASGI application", asyncio's unretrieved tasks.
_RETELLERS = frozenset({"uvicorn.error", "asyncio"})


def mark_logged(exc: BaseException) -> None:
    """Note that `exc` has been logged with its traceback."""
    try:
        setattr(exc, _MARK, True)
    except (AttributeError, TypeError):
        pass  # a type that takes no attributes: at worst it is told twice


def is_logged(exc: BaseException) -> bool:
    return getattr(exc, _MARK, False) is True


def type_name(exc: BaseException) -> str:
    """`exception.type`: the module-qualified class name, without `builtins.`."""
    cls = type(exc)
    if cls.__module__ == "builtins":
        return cls.__qualname__
    return f"{cls.__module__}.{cls.__qualname__}"


def report(boundary: str, exc: BaseException, *, level: int = logging.ERROR, **extra: object) -> None:
    """Log, count and mark a bug that reached `boundary`. Does nothing for
    an exception a boundary already reported."""
    if is_logged(exc):
        return
    mark_logged(exc)
    metrics.UNHANDLED_ERRORS.labels(boundary).inc()
    log.log(level, "unhandled error", exc_info=exc, extra={"boundary": boundary, **extra})


class LogOnceFilter(logging.Filter):
    """Drops uvicorn's and asyncio's retelling of an exception a boundary
    already logged.

    Goes on each handler, not on the root logger: a logger's own filters
    never see the records its children propagate to it."""

    def filter(self, record: logging.LogRecord) -> bool:
        if record.name not in _RETELLERS or not record.exc_info:
            return True
        exc = record.exc_info[1]
        return exc is None or not is_logged(exc)


def process_excepthook(
    exc_type: type[BaseException], exc: BaseException, tb: TracebackType | None
) -> None:
    """`sys.excepthook`: the process is about to die of `exc`. One CRITICAL
    JSON line instead of a bare traceback on stderr."""
    if issubclass(exc_type, KeyboardInterrupt):
        sys.__excepthook__(exc_type, exc, tb)
        return
    report("process", exc, level=logging.CRITICAL)


def thread_excepthook(args: threading.ExceptHookArgs) -> None:
    """`threading.excepthook`: a thread's target raised. That thread is gone;
    the process carries on."""
    if args.exc_type is SystemExit:
        return  # a thread that chose to exit, which the default hook ignores too
    if args.exc_value is None:
        threading.__excepthook__(args)
        return
    report("thread", args.exc_value, thread_name=args.thread.name if args.thread else None)


def install_excepthooks() -> None:
    """Route uncaught exceptions in threads and the main thread through
    `report`. Plain assignments: calling it again changes nothing."""
    sys.excepthook = process_excepthook
    threading.excepthook = thread_excepthook


class UnhandledErrorMiddleware:
    """The HTTP boundary: an exception escaping a route becomes a 500 envelope.

    It sits inside the request context and CORS (agentpit/ops/wiring.py), so
    the 500 carries the request id, the CORS headers and the security
    headers. Without them a browser reports a bare network error and nobody
    can tell which request failed. It answers instead of re-raising, so its
    ERROR line is the only record.

    A response that already started cannot become a 500: the exception is
    logged here, then re-raised so the server drops the connection.

    `respond` builds the 500; the API passes its error envelope.
    """

    def __init__(self, app: ASGIApp, *, respond: Callable[[], Response]) -> None:
        self.app = app
        self.respond = respond

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def send_wrapper(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        except ClientDisconnect:
            # The caller went away mid-request: nobody to answer, nothing broken.
            log.debug("client disconnected", extra={"path": scope.get("path")})
        except Exception as exc:
            holder = timing.current.get()
            if holder is not None:
                holder.exception_type = type_name(exc)
            report("http", exc, http_method=scope.get("method"), path=scope.get("path"))
            if started:
                raise
            await self.respond()(scope, receive, send)
