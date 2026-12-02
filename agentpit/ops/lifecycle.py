"""Process lifecycle: knowing that a shutdown has begun.

uvicorn, on SIGTERM, stops accepting connections and then waits up to
`--timeout-graceful-shutdown` for the open ones to finish before it runs the
lifespan shutdown. Two things must happen at the START of that window, not at
its end:

* `/readyz` must say 503 so a load balancer (blue/green, later) stops routing
  here while in-flight requests finish;
* long-lived responses (`/live` SSE streams, up to 10 minutes each) must end,
  or every deploy waits out the whole grace period for them.

uvicorn exposes no hook for that moment, so `install_drain_hook` chains our
handler in front of the one uvicorn installed. It runs from the lifespan
startup, which uvicorn executes inside its own signal capture, so the handler
found there is uvicorn's.
"""
import logging
import os
import signal
import sys
import threading
import time
import traceback
from collections.abc import Callable

log = logging.getLogger(__name__)

_draining = threading.Event()
_drain_started: float | None = None
_ready = threading.Event()
_listeners: list[Callable[[], None]] = []
# Seconds from the start of draining to a forced exit; None = never (tests,
# and any process that did not install the hook).
_deadline: float | None = None


def draining() -> bool:
    return _draining.is_set()


def ready() -> bool:
    """Startup finished: the lifespan reached its `yield`."""
    return _ready.is_set()


def mark_ready() -> None:
    _ready.set()


def on_drain(listener: Callable[[], None]) -> None:
    """Call `listener` (from the signal handler: keep it tiny and non-blocking)
    once draining starts."""
    _listeners.append(listener)


def start_draining(reason: str = "shutdown") -> None:
    global _drain_started
    if _draining.is_set():
        return
    _drain_started = time.monotonic()
    _draining.set()
    _ready.clear()
    log.warning("draining for %s: /readyz now answers 503, live streams end", reason)
    if _deadline is not None:
        threading.Thread(
            target=_exit_at_deadline, args=(_deadline,), name="shutdown deadline", daemon=True
        ).start()
    for listener in list(_listeners):
        try:
            listener()
        except Exception:
            log.exception("drain listener failed")


def reset() -> None:
    """Back to a fresh process; tests and the lifespan shutdown use this."""
    global _drain_started
    _draining.clear()
    _ready.clear()
    _drain_started = None


def _exit_at_deadline(seconds: float) -> None:
    """Background loops are cancelled at shutdown, but a thread one of them
    started (`asyncio.to_thread`: a leaderboard pass, a catalogue walk) runs
    on, and Python waits for it at exit -- up to 300 s for the default
    executor, past docker's stop_grace_period, which then SIGKILLs with
    nothing in the logs. This exits first, naming what was abandoned. A
    cut-off thread loses only work its next run redoes: database writes roll
    back, a chain send either went out (the settlement check finds it) or
    did not."""
    time.sleep(seconds)
    alive = [
        t for t in threading.enumerate()
        if t is not threading.current_thread() and not t.daemon and t is not threading.main_thread()
    ]
    frames = sys._current_frames()
    for t in alive:
        frame = frames.get(t.ident or -1)
        where = "".join(traceback.format_stack(frame, limit=3)).strip() if frame else "?"
        log.error("shutdown deadline: abandoning thread %s at\n%s", t.name, where)
    log.error(
        "shutdown deadline of %.0fs passed with %d thread(s) still running; exiting",
        seconds, len(alive),
    )
    for handler in logging.getLogger().handlers:
        try:
            handler.flush()
        except Exception:
            pass
    os._exit(1)


def install_drain_hook(deadline_seconds: float | None = None) -> Callable[[], None]:
    """Chain `start_draining` in front of the current SIGTERM/SIGINT handlers.

    Returns a function restoring the previous handlers. Outside the main
    thread (a TestClient lifespan runs in a worker thread) signals cannot be
    touched, and nothing is installed.
    """
    global _deadline
    if threading.current_thread() is not threading.main_thread():
        return lambda: None
    _deadline = deadline_seconds or None
    previous: dict[int, object] = {}
    for sig in (signal.SIGTERM, signal.SIGINT):
        prev = signal.getsignal(sig)
        previous[sig] = prev

        def handler(signum, frame, _prev=prev):
            start_draining(signal.Signals(signum).name)
            if callable(_prev):
                _prev(signum, frame)
            elif _prev == signal.SIG_DFL:
                # Nobody was handling it: behave as if we were never here.
                signal.signal(signum, signal.SIG_DFL)
                signal.raise_signal(signum)

        signal.signal(sig, handler)

    def restore() -> None:
        # The deadline stays armed: restore runs at the end of the lifespan,
        # and the threads it guards against outlive it.
        if threading.current_thread() is not threading.main_thread():
            return
        for sig, prev in previous.items():
            signal.signal(sig, prev)  # type: ignore[arg-type]

    return restore
