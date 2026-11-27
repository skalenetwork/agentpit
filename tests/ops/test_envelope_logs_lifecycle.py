"""The error envelope, the JSON log format, Sentry scrubbing and the drain
hook -- the small pieces under the middleware."""
import json
import logging
import os
import signal
import threading

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from agentpit.api.errors import error_body, retry_seconds
from agentpit.domain.exceptions import RateLimitedError, SettlementPendingError, TradingPausedError
from agentpit.ops import lifecycle, logs, sentry, wiring
from agentpit.ops.http import RequestContextMiddleware


def _stub(exc: Exception) -> TestClient:
    app = FastAPI()
    app.add_exception_handler(RateLimitedError, wiring._rate_limited)
    app.add_exception_handler(TradingPausedError, wiring._trading_paused)
    app.add_exception_handler(SettlementPendingError, wiring._settlement_pending)

    @app.get("/raises")
    def _raises():
        raise exc

    return TestClient(app, raise_server_exceptions=False)


def test_inflight_refusal_is_a_429_envelope():
    r = _stub(RateLimitedError("too_many_inflight_orders", "wait", 1)).get("/raises")
    assert r.status_code == 429
    assert r.json() == {
        "detail": "wait", "code": "too_many_inflight_orders", "message": "wait", "retry_after": 1,
    }
    assert r.headers["retry-after"] == "1"


def test_settlement_pending_is_a_retryable_409_envelope():
    r = _stub(SettlementPendingError()).get("/raises")
    assert r.status_code == 409
    body = r.json()
    assert body["code"] == "settlement_pending" and body["retry_after"] == 5
    assert r.headers["retry-after"] == "5"


def test_trading_paused_is_a_503_envelope_that_says_cancels_work():
    r = _stub(TradingPausedError()).get("/raises")
    assert r.status_code == 503
    body = r.json()
    assert body["code"] == "trading_paused" and body["retry_after"] == 30
    assert "Cancels still work" in body["message"]


def test_retry_after_is_whole_seconds_and_never_zero():
    assert retry_seconds(0.01) == 1
    assert retry_seconds(2.2) == 3
    assert error_body("x", "y") == {"detail": "y", "code": "x", "message": "y", "retry_after": None}


# --- logs -------------------------------------------------------------------


def _record(msg="hello %s", args=("world",), **extra) -> logging.LogRecord:
    record = logging.LogRecord("agentpit.test", logging.WARNING, __file__, 1, msg, args, None)
    for k, v in extra.items():
        setattr(record, k, v)
    return record


def test_json_lines_carry_the_request_id_and_extras():
    token = logs.request_id.set("rid-123456")
    try:
        record = _record(route="/order", status=429)
        logs.RequestIdFilter().filter(record)
        line = json.loads(logs.JsonFormatter().format(record))
    finally:
        logs.request_id.reset(token)
    assert line["msg"] == "hello world"
    assert line["level"] == "WARNING" and line["logger"] == "agentpit.test"
    assert line["request_id"] == "rid-123456"
    assert line["route"] == "/order" and line["status"] == 429
    assert line["ts"].endswith("+00:00")


def test_json_lines_carry_the_traceback():
    try:
        raise ValueError("bad")
    except ValueError:
        import sys

        record = _record()
        record.exc_info = sys.exc_info()
    line = json.loads(logs.JsonFormatter().format(record))
    assert "ValueError: bad" in line["exc"]


def test_auto_format_is_json_off_a_terminal():
    class Tty:
        def isatty(self):
            return True

    class Pipe:
        def isatty(self):
            return False

    assert logs.use_json("auto", Pipe()) and not logs.use_json("auto", Tty())
    assert logs.use_json("json", Tty()) and not logs.use_json("text", Pipe())


def test_a_log_line_inside_a_request_names_the_request():
    seen: list[str | None] = []

    class Grab(logging.Handler):
        def emit(self, record):
            seen.append(getattr(record, "request_id", None))

    app = FastAPI()
    app.add_middleware(RequestContextMiddleware)

    @app.get("/sync")
    def _sync():  # a sync route: runs in the threadpool
        logging.getLogger("agentpit.test.inner").warning("inside")
        return {}

    handler = Grab()
    handler.addFilter(logs.RequestIdFilter())
    inner = logging.getLogger("agentpit.test.inner")
    inner.addHandler(handler)
    try:
        r = TestClient(app).get("/sync", headers={"X-Request-ID": "abcdefgh-1"})
    finally:
        inner.removeHandler(handler)
    assert r.headers["x-request-id"] == "abcdefgh-1"
    assert seen == ["abcdefgh-1"]


# --- sentry -----------------------------------------------------------------


def test_sentry_events_lose_every_credential():
    event = {
        "request": {
            "headers": {
                "X-API-Key": "ap_secret",
                "Authorization": "Bearer t",
                "X-Admin-Token": "adm",
                "User-Agent": "bot/1",
            },
            "cookies": {"a": "b"},
            "data": {"code": "123456"},
            "query_string": "api_key=abc",
        }
    }
    token = logs.request_id.set("rid-sentry-1")
    try:
        out = sentry.scrub(event)
    finally:
        logs.request_id.reset(token)
    headers = out["request"]["headers"]
    assert headers["X-API-Key"] == headers["Authorization"] == headers["X-Admin-Token"] == "[Filtered]"
    assert headers["User-Agent"] == "bot/1"
    assert "cookies" not in out["request"]
    assert out["request"]["data"] == "[Filtered]"
    assert out["request"]["query_string"] == "[Filtered]"
    assert out["tags"]["request_id"] == "rid-sentry-1"


def test_sentry_stays_off_without_a_dsn():
    from agentpit.config import Settings

    assert sentry.init(Settings(sentry_dsn="")) is False


# --- drain hook ---------------------------------------------------------------


@pytest.fixture
def fresh_lifecycle():
    lifecycle.reset()
    yield
    lifecycle.reset()


@pytest.mark.skipif(
    threading.current_thread() is not threading.main_thread(), reason="signals need the main thread"
)
def test_sigterm_starts_draining_then_runs_the_previous_handler(fresh_lifecycle):
    calls: list[int] = []
    previous = signal.signal(signal.SIGTERM, lambda signum, _frame: calls.append(signum))
    ended: list[bool] = []
    lifecycle.on_drain(lambda: ended.append(True))
    try:
        restore = lifecycle.install_drain_hook()
        lifecycle.mark_ready()
        os.kill(os.getpid(), signal.SIGTERM)
        assert lifecycle.draining() and not lifecycle.ready()
        assert calls == [signal.SIGTERM]
        assert ended == [True]
        restore()
        assert signal.getsignal(signal.SIGTERM) is not None
    finally:
        lifecycle._listeners.clear()
        signal.signal(signal.SIGTERM, previous)


def test_the_hook_is_a_no_op_off_the_main_thread(fresh_lifecycle):
    out = []
    t = threading.Thread(target=lambda: out.append(lifecycle.install_drain_hook()))
    t.start()
    t.join()
    out[0]()  # restore is callable and harmless
    assert not lifecycle.draining()


def test_the_shutdown_deadline_names_stuck_threads_and_exits(monkeypatch, caplog):
    stuck = threading.Event()
    worker = threading.Thread(target=lambda: stuck.wait(5), name="leaderboard pass")
    worker.start()
    exits: list[int] = []
    monkeypatch.setattr(lifecycle.time, "sleep", lambda _s: None)
    monkeypatch.setattr(lifecycle.os, "_exit", exits.append)
    try:
        with caplog.at_level(logging.ERROR, logger="agentpit.ops.lifecycle"):
            lifecycle._exit_at_deadline(80)
    finally:
        stuck.set()
        worker.join()
    assert exits == [1]
    assert any("abandoning thread leaderboard pass" in r.getMessage() for r in caplog.records)


def test_no_deadline_thread_without_the_hook(fresh_lifecycle, monkeypatch):
    started = []
    monkeypatch.setattr(lifecycle, "_exit_at_deadline", lambda s: started.append(s))
    monkeypatch.setattr(lifecycle, "_deadline", None)
    lifecycle.start_draining("test")
    assert started == []


def test_sentry_starts_with_a_valid_dsn_and_the_scrubber_installed():
    import sentry_sdk

    from agentpit.config import Settings

    try:
        assert sentry.init(Settings(sentry_dsn="https://public@o0.ingest.example.invalid/1"))
        client = sentry_sdk.get_client()
        assert client.is_active()
        assert client.options["before_send"] is sentry.scrub
        assert client.options["send_default_pii"] is False
        assert client.options["max_request_body_size"] == "never"
    finally:
        sentry_sdk.init(dsn=None)


def test_a_garbage_sentry_dsn_is_logged_and_never_raises(caplog):
    from agentpit.config import Settings

    with caplog.at_level(logging.ERROR, logger="agentpit.ops.sentry"):
        assert sentry.init(Settings(sentry_dsn="not a dsn")) is False
    assert any("Sentry is OFF" in r.getMessage() for r in caplog.records)


def test_sentry_never_sends_frame_locals():
    """A local named `key` holding a secret must not reach Sentry, through
    the real SDK path (event built from a live exception, then before_send)."""
    import sentry_sdk

    from agentpit.config import Settings

    sent: list[dict] = []

    class _Capture(sentry_sdk.transport.Transport):
        def capture_envelope(self, envelope):
            for item in envelope.items:
                if item.type == "event":
                    sent.append(item.payload.json)

    try:
        assert sentry.init(Settings(sentry_dsn="https://public@o0.ingest.example.invalid/1"))
        client = sentry_sdk.get_client()
        assert client.options["include_local_variables"] is False
        client.transport = _Capture(client.options)

        def leaky():
            # Built at runtime: a literal would also appear in the source
            # context lines Sentry sends, which are not what this tests.
            key = "-".join(["0xprivatekey", "zq81", "vx"])  # noqa: F841
            raise RuntimeError("boom")

        try:
            leaky()
        except RuntimeError:
            sentry_sdk.capture_exception()
        sentry_sdk.flush(2)
    finally:
        sentry_sdk.init(dsn=None)
    assert sent, "the event was not captured"
    blob = json.dumps(sent)
    assert "0xprivatekey-zq81-vx" not in blob
    frames = sent[0]["exception"]["values"][0]["stacktrace"]["frames"]
    assert frames and all("vars" not in f for f in frames)


def test_scrub_drops_vars_even_if_the_sdk_sent_them():
    event = {"exception": {"values": [{"stacktrace": {"frames": [{"function": "f", "vars": {"key": "s"}}]}}]},
             "threads": {"values": [{"stacktrace": {"frames": [{"vars": {"row": "s"}}]}}]}}
    out = sentry.scrub(event)
    assert "vars" not in out["exception"]["values"][0]["stacktrace"]["frames"][0]
    assert "vars" not in out["threads"]["values"][0]["stacktrace"]["frames"][0]
