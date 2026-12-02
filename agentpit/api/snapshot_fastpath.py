"""Answering a repeated snapshot GET on the event loop, with no worker thread.

A snapshot endpoint's route is a plain function: FastAPI runs it, and each of
its sync dependencies, on a worker thread. In one process shared with the
mirror, sync and chain loops, every one of those hops waits its turn for the
interpreter, and that wait -- not the database -- is where the 0.3-2.8 s
stalls on cheap, cached answers came from.

So the first answer to a request target (path and query) is remembered with
the snapshot builds it was made from, and while every one of those builds is
still current and fresh the same target is answered here, straight from the
bytes already rendered: no routing, no dependencies, no thread. Anything else
-- a build replaced or due, a HEAD, a target not seen since -- goes to the
route as before, which is still the only code that decides what a URL means.

Memory is bounded twice: at most `MAX_ENTRIES` targets, and only bodies a
build already keeps (or a target without a query string) are remembered, so
the cache holds references to existing bytes rather than a copy per query.
"""
import threading
import time
from collections import OrderedDict
from collections.abc import Awaitable, Callable, MutableMapping
from dataclasses import dataclass
from typing import Any

from starlette.requests import Request

from agentpit.ops import timing
from agentpit.services import snapshot
from agentpit.services.snapshot import Rendered, Snapshot

Scope = MutableMapping[str, Any]
Message = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]
ASGIApp = Callable[[Scope, Receive, Send], Awaitable[None]]

MAX_ENTRIES = 1024
#: Bodies held, in bytes: an agent page or a board view is up to a few
#: hundred KB, and an entry whose build was replaced keeps its bytes until
#: it is read again or evicted.
MAX_BYTES = 64 * 1024 * 1024


@dataclass(frozen=True)
class Entry:
    #: (snapshot, build version, max age) for every snapshot the answer read.
    builds: tuple[tuple[Snapshot[Any], int, float | None], ...]
    rendered: Rendered
    headers: tuple[tuple[bytes, bytes], ...]
    route: Any

    def fresh(self, now: float) -> bool:
        return all(snap.fresh(version, max_age, now) for snap, version, max_age in self.builds)


class FastPath:
    def __init__(self, max_entries: int = MAX_ENTRIES, max_bytes: int = MAX_BYTES) -> None:
        self.max_entries = max_entries
        self.max_bytes = max_bytes
        self._entries: OrderedDict[tuple[str, bytes], Entry] = OrderedDict()
        self._bytes = 0
        self._lock = threading.Lock()

    def __len__(self) -> int:
        return len(self._entries)

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()
            self._bytes = 0

    def _drop(self, key: tuple[str, bytes]) -> None:
        entry = self._entries.pop(key)
        self._bytes -= len(entry.rendered.body)

    def remember(self, request: Request, rendered: Rendered, headers: dict[str, str]) -> None:
        """From the route's response: keep it for the next identical GET when
        every snapshot it read is fresh and the body is one a build keeps."""
        reads = snapshot.reads()
        scope = request.scope
        if not reads or scope.get("method") != "GET":
            return
        query: bytes = scope.get("query_string", b"")
        if query and not any(read.keeps(rendered) for read in reads):
            return
        now = time.time()
        if not all(read.fresh(now) for read in reads):
            return
        if len(rendered.body) > self.max_bytes // 16:
            return
        entry = Entry(
            builds=tuple((read.snapshot, read.version, read.max_age) for read in reads),
            rendered=rendered,
            headers=tuple((k.lower().encode(), v.encode()) for k, v in headers.items()),
            route=scope.get("route"),
        )
        key = (scope["path"], query)
        with self._lock:
            if key in self._entries:
                self._drop(key)
            self._entries[key] = entry
            self._bytes += len(rendered.body)
            while len(self._entries) > self.max_entries or self._bytes > self.max_bytes:
                self._drop(next(iter(self._entries)))

    def lookup(self, path: str, query: bytes) -> Entry | None:
        key = (path, query)
        entry = self._entries.get(key)
        if entry is None:
            return None
        if not entry.fresh(time.time()):
            with self._lock:
                if self._entries.get(key) is entry:
                    self._drop(key)
            return None
        return entry


FAST = FastPath()


def _if_none_match(scope: Scope) -> str | None:
    for k, v in scope.get("headers", []):
        if k == b"if-none-match":
            return v.decode("latin-1")
    return None


def _matches(if_none_match: str | None, etag: str) -> bool:
    if not if_none_match:
        return False
    if if_none_match.strip() == "*":
        return True
    bare = etag.removeprefix("W/")
    return any(tag.strip().removeprefix("W/") == bare for tag in if_none_match.split(","))


class SnapshotFastPathMiddleware:
    """Pure ASGI. Sits inside the rate limiter, CORS and the request context,
    so a fast answer still gets their headers, limits and metrics."""

    def __init__(self, app: ASGIApp, store: FastPath = FAST) -> None:
        self.app = app
        self.store = store

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] != "GET":
            await self.app(scope, receive, send)
            return
        entry = self.store.lookup(scope["path"], scope.get("query_string", b""))
        if entry is None:
            snapshot.track_reads()
            await self.app(scope, receive, send)
            return
        if entry.route is not None:
            scope["route"] = entry.route  # the metrics label, as routing would set it
        timing.record_snapshot("hit")
        headers = list(entry.headers)
        if _matches(_if_none_match(scope), entry.rendered.etag):
            await send({"type": "http.response.start", "status": 304, "headers": headers})
            await send({"type": "http.response.body", "body": b""})
            return
        body = entry.rendered.body
        headers += [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]
        await send({"type": "http.response.start", "status": 200, "headers": headers})
        await send({"type": "http.response.body", "body": body})
