"""One boundary for unhandled errors (agentpit/ops/errors.py).

A bug in a request is answered as the 500 envelope with every header a
normal answer carries, logged exactly once at ERROR with its request id, and
counted once. A response that fails after it started is logged once and
re-raised, and the server's retelling of it is dropped. 4xx answers are
unchanged.
"""
import json
import logging
import re
import sys
import threading
import warnings
from contextlib import contextmanager
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient
from starlette.requests import ClientDisconnect

from agentpit.api.exception_handlers import (
    INTERNAL_ERROR,
    ErrorEnvelope,
    envelope,
    internal_error,
    register_exception_handlers,
)
from agentpit.api.main import app
from agentpit.config import Settings
from agentpit.domain.exceptions import NotFoundError
from agentpit.ops import errors, logs, metrics
from agentpit.ops.http import RequestContextMiddleware

ROOT = Path(__file__).resolve().parents[2]


class Boom(RuntimeError):
    pass


class _Seen(logging.Handler):
    """Every record that reaches the root logger, through the same filters
    the production stderr handler carries."""

    def __init__(self) -> None:
        super().__init__(logging.DEBUG)
        self.records: list[logging.LogRecord] = []
        self.addFilter(logs.RequestIdFilter())
        self.addFilter(errors.LogOnceFilter())

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(record)

    def at_error(self) -> list[logging.LogRecord]:
        return [r for r in self.records if r.levelno >= logging.ERROR]

    def access(self) -> list[logging.LogRecord]:
        return [r for r in self.records if r.name == "agentpit.access"]


@contextmanager
def capture():
    seen = _Seen()
    root = logging.getLogger()
    root.addHandler(seen)
    try:
        yield seen
    finally:
        root.removeHandler(seen)


@pytest.fixture
def route():
    """Adds a route to the real app for one test, so the request runs
    through the middleware stack app.py builds, in its order."""
    added = []

    def add(path, endpoint):
        app.add_api_route(path, endpoint, methods=["GET"])
        added.append(app.router.routes[-1])

    yield add
    for r in added:
        app.router.routes.remove(r)


@pytest.fixture
def restore_logging():
    """`logs.configure` replaces process-wide state; put it back after."""
    root = logging.getLogger()
    saved = (root.handlers[:], root.level, sys.excepthook, threading.excepthook, warnings.showwarning)
    yield
    root.handlers[:], level, sys.excepthook, threading.excepthook, showwarning = saved
    root.setLevel(level)
    logging.captureWarnings(False)
    warnings.showwarning = showwarning


def _count(counter, *labels) -> float:
    return counter.labels(*labels)._value.get()


ORIGIN = Settings().cors_origins[0]


# --- the HTTP boundary -------------------------------------------------------


def test_a_bug_is_a_500_envelope_with_cors_request_id_and_security_headers(route):
    def _raises():
        raise Boom("the secret details of the failure")

    route("/__test/boom", _raises)
    bugs = _count(metrics.UNHANDLED_ERRORS, "http")
    answered = _count(metrics.HTTP_ERROR_RESPONSES, "/__test/boom", "internal_error")

    with capture() as seen:
        r = TestClient(app).get(
            "/__test/boom", headers={"Origin": ORIGIN, "X-Request-ID": "bug-request-1"}
        )

    assert r.status_code == 500
    assert r.headers["access-control-allow-origin"] == ORIGIN
    assert r.headers["x-request-id"] == "bug-request-1"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.json() == envelope(500, INTERNAL_ERROR)
    ErrorEnvelope.model_validate(r.json())
    assert "secret" not in r.text

    # Exactly one ERROR line, the boundary's, naming the request.
    (err,) = seen.at_error()
    assert err.getMessage() == "unhandled error"
    assert err.request_id == "bug-request-1"  # type: ignore[attr-defined]
    assert err.exc_info and isinstance(err.exc_info[1], Boom)
    line = json.loads(logs.JsonFormatter().format(err))
    assert line["request_id"] == "bug-request-1"
    assert line["exception.type"] == f"{__name__}.Boom"
    assert line["exception.message"] == "the secret details of the failure"
    assert "Boom: the secret details" in line["exc"]

    # The access line says what happened, at WARNING: never a second ERROR.
    (access,) = seen.access()
    assert access.levelno == logging.WARNING
    assert access.code == "internal_error"  # type: ignore[attr-defined]
    assert getattr(access, "exception.type") == f"{__name__}.Boom"

    assert _count(metrics.UNHANDLED_ERRORS, "http") == bugs + 1
    assert _count(metrics.HTTP_ERROR_RESPONSES, "/__test/boom", "internal_error") == answered + 1


def test_a_stream_that_fails_midway_is_logged_once_and_reraised(route, restore_logging):
    def _chunks():
        yield b"the first chunk\n"
        raise Boom("midway")

    route("/__test/stream", lambda: StreamingResponse(_chunks()))
    logs.configure("json")
    bugs = _count(metrics.UNHANDLED_ERRORS, "http")

    with capture() as seen:
        with pytest.raises(Boom) as caught:
            TestClient(app).get("/__test/stream", headers={"X-Request-ID": "stream-request-1"})
        (err,) = seen.at_error()
        assert err.request_id == "stream-request-1"  # type: ignore[attr-defined]
        assert errors.is_logged(caught.value)

        # The server tells it again once the app re-raises (uvicorn's exact
        # call): that line is dropped, and not counted.
        retold = _count(metrics.LOG_MESSAGES, "ERROR", "uvicorn.error")
        logging.getLogger("uvicorn.error").error("Exception in ASGI application\n", exc_info=caught.value)
        assert len(seen.at_error()) == 1
        assert _count(metrics.LOG_MESSAGES, "ERROR", "uvicorn.error") == retold

        # An exception no boundary logged still gets through, and counts.
        logging.getLogger("uvicorn.error").error("Exception in ASGI application\n", exc_info=Boom("fresh"))
        assert len(seen.at_error()) == 2
        assert _count(metrics.LOG_MESSAGES, "ERROR", "uvicorn.error") == retold + 1

    assert _count(metrics.UNHANDLED_ERRORS, "http") == bugs + 1


def test_a_4xx_is_unchanged_and_logs_no_error(route):
    def _missing():
        raise NotFoundError("There is no such thing.")

    route("/__test/missing", _missing)
    bugs = _count(metrics.UNHANDLED_ERRORS, "http")
    answered = _count(metrics.HTTP_ERROR_RESPONSES, "/__test/missing", "not_found")

    with capture() as seen:
        r = TestClient(app).get("/__test/missing", headers={"Origin": ORIGIN})

    assert r.status_code == 404
    assert r.json() == envelope(404, "There is no such thing.")
    assert r.headers["access-control-allow-origin"] == ORIGIN
    assert seen.at_error() == []
    (access,) = seen.access()
    assert access.levelno == logging.INFO
    assert access.code == "not_found"  # type: ignore[attr-defined]
    assert not hasattr(access, "exception.type")
    assert _count(metrics.UNHANDLED_ERRORS, "http") == bugs
    assert _count(metrics.HTTP_ERROR_RESPONSES, "/__test/missing", "not_found") == answered + 1


def test_an_answer_without_an_envelope_still_counts_with_a_status_code():
    """A refused CORS preflight is answered by the CORS layer in plain text."""
    before = _count(metrics.HTTP_ERROR_RESPONSES, "unmatched", "http_400")
    r = TestClient(app).options(
        "/order",
        headers={"Origin": ORIGIN, "Access-Control-Request-Method": "POST",
                 "Access-Control-Request-Headers": "x-something-odd"},
    )
    assert r.status_code == 400
    assert _count(metrics.HTTP_ERROR_RESPONSES, "unmatched", "http_400") == before + 1


def test_a_bug_outside_the_boundary_is_logged_once_by_the_last_resort():
    """Raised by a middleware the boundary does not wrap: Starlette's
    outermost handler answers it, logs it once with the request id from the
    scope, and the server's retelling is dropped."""

    class Broken:
        def __init__(self, inner):
            self.inner = inner

        async def __call__(self, scope, receive, send):
            if scope["type"] == "http":
                raise Boom("outside")
            await self.inner(scope, receive, send)

    stub = FastAPI()
    register_exception_handlers(stub)
    stub.add_middleware(Broken)
    stub.add_middleware(RequestContextMiddleware)
    bugs = _count(metrics.UNHANDLED_ERRORS, "http")

    with capture() as seen:
        with pytest.raises(Boom) as caught:
            TestClient(stub).get("/", headers={"X-Request-ID": "outer-request-1"})

    (err,) = seen.at_error()
    assert err.getMessage() == "unhandled error"
    assert err.request_id == "outer-request-1"  # type: ignore[attr-defined]
    assert errors.is_logged(caught.value)
    assert _count(metrics.UNHANDLED_ERRORS, "http") == bugs + 1
    # Its access line reads like one the boundary answered.
    (access,) = seen.access()
    assert access.levelno == logging.WARNING
    assert access.code == "internal_error"  # type: ignore[attr-defined]
    assert getattr(access, "exception.type") == f"{__name__}.Boom"


async def test_a_client_that_disconnects_is_not_a_bug():
    async def gone(scope, receive, send):
        raise ClientDisconnect()

    boundary = errors.UnhandledErrorMiddleware(gone, respond=internal_error)
    sent = []

    async def send(message):
        sent.append(message)

    async def receive():
        return {"type": "http.disconnect"}

    bugs = _count(metrics.UNHANDLED_ERRORS, "http")
    with capture() as seen:
        await boundary({"type": "http", "method": "POST", "path": "/order"}, receive, send)
    assert sent == []  # nobody to answer
    assert seen.at_error() == []
    assert _count(metrics.UNHANDLED_ERRORS, "http") == bugs


# --- the log-once filter ------------------------------------------------------


def _record(logger: str, exc: BaseException) -> logging.LogRecord:
    return logging.LogRecord(logger, logging.ERROR, __file__, 1, "x", None, (type(exc), exc, None))


def test_the_filter_drops_only_retellings_of_a_logged_exception():
    keep = errors.LogOnceFilter()
    logged, fresh = Boom("logged"), Boom("fresh")
    errors.mark_logged(logged)
    assert not keep.filter(_record("uvicorn.error", logged))
    assert not keep.filter(_record("asyncio", logged))
    assert keep.filter(_record("uvicorn.error", fresh))
    # Our own lines are never dropped, marked or not.
    assert keep.filter(_record("agentpit.ops.errors", logged))


def test_report_logs_counts_and_marks_once():
    exc = Boom("once")
    before = _count(metrics.UNHANDLED_ERRORS, "task")
    with capture() as seen:
        errors.report("task", exc)
        errors.report("task", exc)
    (err,) = seen.at_error()
    assert err.boundary == "task"  # type: ignore[attr-defined]
    assert errors.is_logged(exc)
    assert _count(metrics.UNHANDLED_ERRORS, "task") == before + 1


# --- configure(): handlers, hooks, warnings ----------------------------------


def test_configure_puts_the_filter_on_both_handlers_and_installs_the_hooks(restore_logging):
    logs.configure("json")
    stream, counter = logging.getLogger().handlers
    assert isinstance(counter, logs.CountingHandler)
    for handler in (stream, counter):
        assert any(isinstance(f, errors.LogOnceFilter) for f in handler.filters)
    assert sys.excepthook is errors.process_excepthook
    assert threading.excepthook is errors.thread_excepthook
    # Configured again, as every create_app does: still exactly these.
    logs.configure("json")
    assert len(logging.getLogger().handlers) == 2
    assert threading.excepthook is errors.thread_excepthook


def test_warnings_and_errors_are_counted_by_level_and_logger(restore_logging):
    logs.configure("json")
    warned = _count(metrics.LOG_MESSAGES, "WARNING", "agentpit.test.counted")
    failed = _count(metrics.LOG_MESSAGES, "ERROR", "agentpit.test.counted")
    logger = logging.getLogger("agentpit.test.counted")
    logger.info("not counted")
    logger.warning("counted")
    logger.error("counted")
    assert _count(metrics.LOG_MESSAGES, "WARNING", "agentpit.test.counted") == warned + 1
    assert _count(metrics.LOG_MESSAGES, "ERROR", "agentpit.test.counted") == failed + 1


def test_python_warnings_become_log_lines(restore_logging):
    logging.captureWarnings(False)  # undo an earlier configure, so this one captures
    logs.configure("json")
    with capture() as seen, warnings.catch_warnings():
        warnings.simplefilter("always")
        warnings.warn("careful", UserWarning)
    assert [r.levelno for r in seen.records if r.name == "py.warnings"] == [logging.WARNING]


def test_a_thread_that_dies_is_one_error_line_and_counted():
    try:
        raise Boom("in a thread")
    except Boom as exc:
        args = threading.ExceptHookArgs((Boom, exc, exc.__traceback__, threading.current_thread()))
    before = _count(metrics.UNHANDLED_ERRORS, "thread")
    with capture() as seen:
        errors.thread_excepthook(args)
    (err,) = seen.at_error()
    assert err.levelno == logging.ERROR and err.boundary == "thread"  # type: ignore[attr-defined]
    assert err.thread_name == threading.current_thread().name  # type: ignore[attr-defined]
    assert _count(metrics.UNHANDLED_ERRORS, "thread") == before + 1


def test_a_thread_that_exits_on_purpose_is_not_an_error():
    args = threading.ExceptHookArgs((SystemExit, SystemExit(0), None, threading.current_thread()))
    with capture() as seen:
        errors.thread_excepthook(args)
    assert seen.at_error() == []


def test_an_exception_that_kills_the_process_is_critical_and_counted():
    try:
        raise Boom("fatal")
    except Boom as exc:
        caught = exc
    before = _count(metrics.UNHANDLED_ERRORS, "process")
    with capture() as seen:
        errors.process_excepthook(Boom, caught, caught.__traceback__)
    (err,) = seen.at_error()
    assert err.levelno == logging.CRITICAL and err.boundary == "process"  # type: ignore[attr-defined]
    assert _count(metrics.UNHANDLED_ERRORS, "process") == before + 1


# --- the JSON line --------------------------------------------------------------


def test_json_lines_name_the_release_when_it_is_set(monkeypatch):
    record = logging.LogRecord("agentpit.test", logging.INFO, __file__, 1, "hi", None, None)
    monkeypatch.delenv("AGENTPIT_RELEASE", raising=False)
    assert "service.version" not in json.loads(logs.JsonFormatter().format(record))
    monkeypatch.setenv("AGENTPIT_RELEASE", "abc1234")
    assert json.loads(logs.JsonFormatter().format(record))["service.version"] == "abc1234"


def test_builtin_exception_types_are_unqualified():
    assert errors.type_name(ValueError()) == "ValueError"
    assert errors.type_name(Boom()) == f"{__name__}.Boom"


# --- alerts ---------------------------------------------------------------------


def test_every_metric_an_alert_reads_is_defined():
    """A renamed metric silently stops its alert firing."""
    rules = (ROOT / "deploy/prometheus/alerts.yml").read_text()
    read = set(re.findall(r"\bagentpit_[a-z0-9_]+", rules))
    suffixes = {"counter": ("_total",), "histogram": ("_bucket", "_sum", "_count")}
    known = set()
    for family in metrics.REGISTRY.collect():
        known.update(family.name + s for s in suffixes.get(family.type, ("",)))
    # Deploy scripts write gauges for the host's textfile collector (backup.prom).
    for script in (ROOT / "deploy").glob("*.sh"):
        known.update(re.findall(r"# TYPE (agentpit_[a-z0-9_]+) gauge", script.read_text()))
    assert read and read <= known, sorted(read - known)
    # Each boundary's series exists before the first bug, so increase() sees it.
    for boundary in metrics.BOUNDARIES:
        assert f'boundary="{boundary}"' in metrics.render()[0].decode()
    # So does each settlement outcome (the monitor's SettlementFailedNow).
    for outcome in ("confirmed", "pending", "failed"):
        assert f'outcome="{outcome}"' in metrics.render()[0].decode()
