"""Process logging: one JSON object per line, each carrying the request id.

`request_id` is a context variable set by the request middleware for the
whole of a request -- the threadpool a sync route runs in copies the context,
so a log line from deep inside a service still names its request. Lines from
background loops carry none.

The JSON shape is flat and stable, so a log shipper can index it without a
parser: `ts` (ISO 8601 UTC), `level`, `logger`, `msg`, then `request_id`,
`service.version` (the build, from AGENTPIT_RELEASE, when it is set), any
`extra={...}` fields a call passed, and with an exception `exception.type`
(module-qualified class), `exception.message` and `exc` (the formatted
traceback). The dotted names are OpenTelemetry's, so other tools read them
as they are.
"""
import contextvars
import json
import logging
import os
import sys
from datetime import datetime, timezone

from agentpit.ops import errors, metrics

request_id: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "request_id", default=None
)

# LogRecord's own attributes; anything else on a record came from `extra=`.
_RESERVED = set(
    logging.LogRecord("", 0, "", 0, "", None, None).__dict__
) | {"message", "asctime", "request_id", "taskName"}


class RequestIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id.get()
        return True


class JsonFormatter(logging.Formatter):
    def __init__(self) -> None:
        super().__init__()
        self.release = os.environ.get("AGENTPIT_RELEASE", "").strip()

    def format(self, record: logging.LogRecord) -> str:
        out: dict = {
            "ts": datetime.fromtimestamp(record.created, timezone.utc).isoformat(
                timespec="milliseconds"
            ),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        rid = getattr(record, "request_id", None)
        if rid:
            out["request_id"] = rid
        if self.release:
            out["service.version"] = self.release
        for key, value in record.__dict__.items():
            if key not in _RESERVED and not key.startswith("_"):
                out[key] = value
        if record.exc_info:
            exc = record.exc_info[1]
            if exc is not None:
                out["exception.type"] = errors.type_name(exc)
                out["exception.message"] = str(exc)
            out["exc"] = self.formatException(record.exc_info)
        elif record.exc_text:
            out["exc"] = record.exc_text
        if record.stack_info:
            out["stack"] = self.formatStack(record.stack_info)
        return json.dumps(out, default=str, ensure_ascii=False)


class TextFormatter(logging.Formatter):
    """The format the API always had, with the request id when there is one."""

    def __init__(self) -> None:
        super().__init__("%(asctime)s - %(name)s - %(levelname)s - %(message)s")

    def format(self, record: logging.LogRecord) -> str:
        line = super().format(record)
        rid = getattr(record, "request_id", None)
        return f"{line} [rid={rid}]" if rid else line


class CountingHandler(logging.Handler):
    """Counts lines at WARNING and above into `agentpit_log_messages_total`,
    which the error-rate alerts read. Behind the same log-once filter as the
    stderr handler, so a line that is not written is not counted."""

    def __init__(self) -> None:
        super().__init__(logging.WARNING)

    def emit(self, record: logging.LogRecord) -> None:
        metrics.LOG_MESSAGES.labels(record.levelname, record.name).inc()


def use_json(log_format: str, stream=None) -> bool:
    if log_format == "json":
        return True
    if log_format == "text":
        return False
    stream = stream or sys.stderr
    return not (hasattr(stream, "isatty") and stream.isatty())


def configure(log_format: str = "auto") -> None:
    """Install one stderr handler on the root logger, and route uvicorn's own
    loggers through it so the error log is JSON too. uvicorn's access log is
    turned off in the image (`--no-access-log`); the request middleware
    writes one line per request instead, with the request id and duration.

    Also: the counting handler beside it, the log-once filter on both,
    `warnings.warn` as WARNING lines, and the thread and process excepthooks
    (agentpit/ops/errors.py), so nothing reaches stderr as a bare traceback.
    Safe to call again: it replaces what an earlier call installed."""
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter() if use_json(log_format) else TextFormatter())
    handler.addFilter(RequestIdFilter())
    counter = CountingHandler()
    for h in (handler, counter):
        h.addFilter(errors.LogOnceFilter())
    root.handlers.clear()
    root.addHandler(handler)
    root.addHandler(counter)
    logging.captureWarnings(True)
    errors.install_excepthooks()
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        lg = logging.getLogger(name)
        lg.handlers.clear()
        lg.propagate = True
