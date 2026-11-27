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
import signal
import threading
import time
from collections.abc import Callable

log = logging.getLogger(__name__)

_draining = threading.Event()
_drain_started: float | None = None
_ready = threading.Event()
_listeners: list[Callable[[], None]] = []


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


def install_drain_hook() -> Callable[[], None]:
    """Chain `start_draining` in front of the current SIGTERM/SIGINT handlers.

    Returns a function restoring the previous handlers. Outside the main
    thread (a TestClient lifespan runs in a worker thread) signals cannot be
    touched, and nothing is installed.
    """
    if threading.current_thread() is not threading.main_thread():
        return lambda: None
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
        if threading.current_thread() is not threading.main_thread():
            return
        for sig, prev in previous.items():
            signal.signal(sig, prev)  # type: ignore[arg-type]

    return restore
