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
from collections import OrderedDict
from collections.abc import Callable, Hashable
from concurrent.futures import Executor, ThreadPoolExecutor
from contextvars import ContextVar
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

    @property
    def renders(self) -> dict[Any, Rendered]:
        return self._renders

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
        register: bool = True,
        executor: Executor | None = None,
    ) -> None:
        """`max_age` seconds after a build it is due for a rebuild, or sooner
        at `deadline(value)` (a wall-clock time the value itself says it turns
        wrong at), or at the next UTC midnight when `daily`.
        `always_serve_stale` starts (and resets) it in serve-stale mode.
        `register=False` keeps it out of `snapshot_health` (one of many in a
        `SnapshotMap`); `executor` runs its background rebuilds instead of a
        thread of their own, which bounds how many run at once."""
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
        self._executor = executor
        if register:
            _REGISTRY[name] = self

    # -- reads -------------------------------------------------------------

    @property
    def current(self) -> "Built[T] | None":
        return self._current

    def get(self, build: Callable[[], T], *, now: float | None = None, max_age: float | None = None) -> Built[T]:
        """The build to serve now. `now` defaults to the wall clock; `max_age`
        overrides the snapshot's own (the board's comes from settings)."""
        now, max_age = self._read_args(now, max_age)
        built = self._ready(build, now, max_age) or self._get(build, now, max_age)
        self._track(built, max_age)
        return built

    def peek(self, build: Callable[[], T], *, now: float | None = None, max_age: float | None = None) -> Built[T] | None:
        """What `get` returns when it needs no build in the caller's thread:
        the current build while fresh, or, served stale, however old (starting
        the background rebuild `get` would). None when `get` would build or
        wait here: cold, or due while inline. It never waits for a build or
        the lock, so an async route can call it on the event loop and take a
        worker thread only on None."""
        now, max_age = self._read_args(now, max_age)
        built = self._ready(build, now, max_age)
        if built is not None:
            self._track(built, max_age)
        return built

    def _read_args(self, now: float | None, max_age: float | None) -> tuple[float, float | None]:
        now = time.time() if now is None else now
        if self._serve_stale and max_age is not None:
            # A max age of 0 means "always fresh" inline; served stale it
            # would start a rebuild on every read.
            max_age = max(max_age, MIN_STALE_AGE_S)
        return now, max_age

    def _track(self, built: Built[T], max_age: float | None) -> None:
        if (reads := _reads.get()) is not None:
            reads.append(Read(self, built.version, max_age, built.renders))

    def fresh(self, version: int, max_age: float | None, now: float | None = None) -> bool:
        """Whether build `version` is still the current one and not yet due,
        at the max age it was read with: a read now would return it unchanged."""
        cur = self._current
        return cur is not None and cur.version == version and not self._due(
            cur, time.time() if now is None else now, max_age
        )

    def _ready(self, build: Callable[[], T], now: float, max_age: float | None) -> Built[T] | None:
        """The build to serve without taking the lock, or None."""
        cur = self._current
        if cur is not None and not self._due(cur, now, max_age):
            timing.record_snapshot("hit")
            return cur
        if cur is not None and self._serve_stale:
            self._kick(build)
            timing.record_snapshot("stale")
            return cur
        return None

    def _get(self, build: Callable[[], T], now: float, max_age: float | None) -> Built[T]:
        """Build under the lock, or share the build another caller made."""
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
            if self._executor is not None:
                self._executor.submit(run)
            else:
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


class SnapshotMap(Generic[T]):
    """One snapshot per key (an agent's address), at most `capacity` of them:
    adding one past that forgets the least recently read. Each behaves like a
    `Snapshot` and the map switches them to serve-stale together. Background
    rebuilds share `workers` threads, so a crawl over many keys queues its
    rebuilds instead of taking a database connection each.

    Only keys a caller has checked exist should be read: the map stores
    whatever it is asked for, and a key whose first build fails is never
    stored. Not in `snapshot_health`: an entry nobody reads again is not
    the refresher falling behind."""

    def __init__(self, name: str, max_age: float, *, capacity: int, workers: int = 2) -> None:
        self.name = name
        self.max_age = max_age
        self.capacity = capacity
        self._entries: OrderedDict[Hashable, Snapshot[T]] = OrderedDict()
        self._lock = threading.Lock()
        self._serve_stale = False
        self._executor = ThreadPoolExecutor(max_workers=workers, thread_name_prefix=f"{name}-refresh")
        _MAPS[name] = self

    def __len__(self) -> int:
        return len(self._entries)

    def entry(self, key: Hashable) -> Snapshot[T]:
        with self._lock:
            snap = self._entries.get(key)
            if snap is None:
                snap = Snapshot[T](
                    f"{self.name}:{key}",
                    self.max_age,
                    register=False,
                    always_serve_stale=self._serve_stale,
                    executor=self._executor,
                )
                self._entries[key] = snap
                while len(self._entries) > self.capacity:
                    self._entries.popitem(last=False)
            else:
                self._entries.move_to_end(key)
            return snap

    def get(self, key: Hashable, build: Callable[[], T], *, max_age: float | None = None) -> Built[T]:
        snap = self.entry(key)
        try:
            return snap.get(build, max_age=max_age)
        except Exception:
            # Nothing to serve and the build failed: do not keep the key.
            with self._lock:
                if snap.current is None and self._entries.get(key) is snap:
                    del self._entries[key]
            raise

    def serve_stale(self, on: bool = True) -> None:
        with self._lock:
            self._serve_stale = on
            for snap in self._entries.values():
                snap.serve_stale(on)

    def reset(self) -> None:
        with self._lock:
            self._entries.clear()
            self._serve_stale = False


@dataclass(frozen=True)
class Read:
    """One snapshot read during a request: which build was served and the
    max age it was read with (see `track_reads`). Holds the build's version,
    not the build, so keeping a Read keeps no old build alive."""

    snapshot: "Snapshot[Any]"
    version: int
    max_age: float | None
    renders: "dict[Any, Rendered]"

    def fresh(self, now: float | None = None) -> bool:
        return self.snapshot.fresh(self.version, self.max_age, now)

    def keeps(self, rendered: Rendered) -> bool:
        """Whether the build keeps this exact body (one of its renders)."""
        return any(r is rendered for r in self.renders.values())


_reads: ContextVar["list[Read] | None"] = ContextVar("agentpit_snapshot_reads", default=None)


def track_reads() -> "list[Read]":
    """Record every snapshot read from here to the end of the current
    context (one request) in the returned list. Worker threads the request
    runs on share the list, since they run in a copy of its context."""
    reads: list[Read] = []
    _reads.set(reads)
    return reads


def reads() -> "list[Read] | None":
    """The snapshot reads of the current request, None outside `track_reads`."""
    return _reads.get()


_REGISTRY: dict[str, Snapshot[Any]] = {}
_MAPS: dict[str, SnapshotMap[Any]] = {}


def snapshot_health(now: float | None = None) -> dict[str, dict[str, Any]]:
    """Every snapshot's state for `/readyz`: `warm` False means never built,
    `stale` True means older than three refresh intervals (the refresher is
    behind or failing). In-memory only: no database, no lock taken."""
    return {name: snap.health(now) for name, snap in sorted(_REGISTRY.items())}


def reset_all() -> None:
    for snap in _REGISTRY.values():
        snap.reset()
    for keyed in _MAPS.values():
        keyed.reset()
