"""Last-good snapshots of what the public pages read, rebuilt off the request path.

The board, the races and /stats used to be rebuilt inside whichever request
found them expired, under a lock every other request queued on: one visitor
paid seconds for a rebuild and everyone behind them waited too (measured 2.8 s
to 5.4 s spikes on /competitions and /stats). A `Snapshot` keeps the last
good build and has two modes:

- **inline** (the default, and what the test suite runs): a read that finds
  no build, or one past its expiry, builds under the lock, so only one caller
  builds and the others wait for it and share the result -- exactly the old
  behaviour.
- **serve-stale** (once `serve_stale()` is called, which the API's refresher
  loop does on startup): a read never builds once a first build exists. It
  returns the last good build however old, and if that build is past its
  expiry it starts one background rebuild (single-flight) as a safety net for
  a stalled refresher. The refresher keeps builds fresh before anyone asks.

Either way a failed rebuild keeps the previous build and records the error;
only a cold read with nothing to serve sees the exception.

`snapshot_health()` reports each snapshot's age for a readiness probe.
"""
import hashlib
import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Generic, TypeVar

from agentpit.ops import timing

log = logging.getLogger(__name__)

T = TypeVar("T")

#: A build slower than this is logged at WARNING, so a slow query shows up
#: before it shows up in visitors' timings.
SLOW_BUILD_S = 1.0
#: A build at least this slow is logged at INFO with its duration (P0-2): the
#: board and stats rebuilds are, the races' rarely.
LOGGED_BUILD_S = 0.1
#: The shortest max age a serve-stale read honours.
MIN_STALE_AGE_S = 1.0


def next_utc_midnight(at: float) -> float:
    return (int(at) // 86_400 + 1) * 86_400


@dataclass(frozen=True)
class Rendered:
    """A response body serialized once per build, and its weak ETag."""

    body: bytes
    etag: str


def weak_etag(*parts: bytes) -> str:
    digest = hashlib.blake2b(digest_size=12)
    for part in parts:
        digest.update(part)
    return f'W/"{digest.hexdigest()}"'


@dataclass
class Built(Generic[T]):
    """One build: the value, when it was built (wall clock, seconds), the
    `now` it was built for (the same in production; a test's logical clock
    otherwise), when it stops being fresh, and the bodies rendered from it so
    far."""

    value: T
    as_of: float
    built_for: float
    expires: float
    took: float
    version: int
    _renders: dict[Any, Rendered] = field(default_factory=lambda: dict[Any, Rendered]())
    _render_lock: threading.Lock = field(default_factory=threading.Lock)

    def render(self, key: Any, make: Callable[[T], Rendered]) -> Rendered:
        """The body for `key`, made from this build once and reused by every
        later caller until the next build replaces this one."""
        hit = self._renders.get(key)
        if hit is not None:
            return hit
        with self._render_lock:
            hit = self._renders.get(key)
            if hit is None:
                hit = self._renders[key] = make(self.value)
            return hit


class Snapshot(Generic[T]):
    def __init__(
        self,
        name: str,
        max_age: float,
        *,
        deadline: Callable[[T], float | None] | None = None,
        daily: bool = False,
        always_serve_stale: bool = False,
    ) -> None:
        """`max_age` seconds after a build it is due for a rebuild, or sooner
        at `deadline(value)` (a wall-clock time the value itself says it turns
        wrong at), or at the next UTC midnight when `daily`.
        `always_serve_stale` starts (and resets) it in serve-stale mode."""
        self.name = name
        self.max_age = max_age
        self._deadline = deadline
        self._daily = daily
        self._current: Built[T] | None = None
        self._lock = threading.Lock()
        self._always_serve_stale = always_serve_stale
        self._serve_stale = always_serve_stale
        self._version = 0
        self.last_error: str | None = None
        self.last_error_at: float | None = None
        self.builds = 0
        _REGISTRY[name] = self

    # -- reads -------------------------------------------------------------

    @property
    def current(self) -> "Built[T] | None":
        return self._current

    def get(self, build: Callable[[], T], *, now: float | None = None, max_age: float | None = None) -> Built[T]:
        """The build to serve now. `now` defaults to the wall clock; `max_age`
        overrides the snapshot's own (the board's comes from settings)."""
        now = time.time() if now is None else now
        if self._serve_stale and max_age is not None:
            # A max age of 0 means "always fresh" inline; served stale it
            # would start a rebuild on every read.
            max_age = max(max_age, MIN_STALE_AGE_S)
        cur = self._current
        if cur is not None and not self._due(cur, now, max_age):
            timing.record_snapshot("hit")
            return cur
        if cur is not None and self._serve_stale:
            self._kick(build)
            timing.record_snapshot("stale")
            return cur
        asked = time.perf_counter()
        with self._lock:
            cur = self._current
            if cur is not None and not self._due(cur, now, max_age):
                timing.record_snapshot("wait", time.perf_counter() - asked)
                return cur
            try:
                return self._build_locked(build, now, max_age, raise_errors=cur is None)
            finally:
                timing.record_snapshot("build", time.perf_counter() - asked)

    def _due(self, cur: Built[T], now: float, max_age: float | None) -> bool:
        age_limit = self.max_age if max_age is None else max_age
        return now >= min(cur.expires, cur.built_for + age_limit)

    def _kick(self, build: Callable[[], T]) -> None:
        """Start one background rebuild unless one is already running."""
        if not self._lock.acquire(blocking=False):
            return

        def run() -> None:
            try:
                self._build_locked(build, time.time(), None, raise_errors=False)
            finally:
                self._lock.release()

        try:
            threading.Thread(target=run, name=f"{self.name}-refresh", daemon=True).start()
        except BaseException:
            self._lock.release()
            raise

    # -- writes ------------------------------------------------------------

    def refresh(self, build: Callable[[], T], *, now: float | None = None) -> Built[T] | None:
        """Rebuild now if the current build is due (or missing), waiting for a
        rebuild already in flight instead of starting a second one. For the
        refresher loop: a failure is logged and the previous build kept."""
        now = time.time() if now is None else now
        with self._lock:
            cur = self._current
            if cur is not None and not self._due(cur, now, None):
                return cur
            return self._build_locked(build, now, None, raise_errors=False)

    def rebuild(self, build: Callable[[], T], *, now: float | None = None) -> Built[T]:
        """Rebuild unconditionally, after a write the next read must see. The
        build starts after any in-flight one finishes, so it reads the write."""
        with self._lock:
            return self._build_locked(build, time.time() if now is None else now, None, raise_errors=True)

    def expire(self) -> None:
        """Mark the current build due: the next read (inline) or refresh
        (serve-stale) rebuilds it. The build itself is still served meanwhile."""
        cur = self._current
        if cur is not None:
            cur.expires = float("-inf")

    def reset(self) -> None:
        """Forget every build and go back to inline mode (tests)."""
        with self._lock:
            self._current = None
            self._serve_stale = self._always_serve_stale
            self.last_error = self.last_error_at = None
            self.builds = 0

    def serve_stale(self, on: bool = True) -> None:
        self._serve_stale = on

    def settle(self) -> None:
        """Return once no build is in flight (tests)."""
        with self._lock:
            pass

    def _build_locked(
        self, build: Callable[[], T], now: float, max_age: float | None, *, raise_errors: bool
    ) -> Built[T]:
        began = time.perf_counter()
        # The data is as of when the build started reading it, not when it finished.
        as_of = time.time()
        try:
            value = build()
        except Exception as exc:
            took = time.perf_counter() - began
            self.last_error, self.last_error_at = f"{type(exc).__name__}: {exc}", time.time()
            if raise_errors or self._current is None:
                log.exception("%s build failed after %.0f ms", self.name, took * 1000)
                raise
            log.exception("%s build failed after %.0f ms; serving the previous build", self.name, took * 1000)
            return self._current
        took = time.perf_counter() - began
        age_limit = self.max_age if max_age is None else max_age
        expires = now + age_limit
        if self._deadline is not None and (turn := self._deadline(value)) is not None:
            expires = min(expires, turn)
        if self._daily:
            expires = min(expires, next_utc_midnight(now))
        self._version += 1
        self.builds += 1
        built = Built(value=value, as_of=as_of, built_for=now, expires=expires, took=took, version=self._version)
        self._current = built
        self.last_error = None
        level = logging.WARNING if took >= SLOW_BUILD_S else logging.INFO if took >= LOGGED_BUILD_S else logging.DEBUG
        log.log(level, "%s built in %.0f ms", self.name, took * 1000)
        return built

    # -- health ------------------------------------------------------------

    def health(self, now: float | None = None) -> dict[str, Any]:
        now = time.time() if now is None else now
        cur = self._current
        age = None if cur is None else max(0.0, now - cur.as_of)
        return {
            "warm": cur is not None,
            "age_s": None if age is None else round(age, 3),
            "as_of": None if cur is None else int(cur.as_of),
            "max_age_s": self.max_age,
            "build_ms": None if cur is None else round(cur.took * 1000, 1),
            "stale": cur is None or age is not None and age > 3 * max(self.max_age, 1.0),
            "serve_stale": self._serve_stale,
            "last_error": self.last_error,
        }


_REGISTRY: dict[str, Snapshot[Any]] = {}


def snapshot_health(now: float | None = None) -> dict[str, dict[str, Any]]:
    """Every snapshot's state for `/readyz`: `warm` False means never built,
    `stale` True means older than three refresh intervals (the refresher is
    behind or failing). In-memory only: no database, no lock taken."""
    return {name: snap.health(now) for name, snap in sorted(_REGISTRY.items())}


def reset_all() -> None:
    for snap in _REGISTRY.values():
        snap.reset()
