"""Where a request's time went, as a `Server-Timing` header on every response.

Production showed public reads answering in ~0.1 s but stalling at 0.3-2.8 s
on about one request in twelve. The header splits each answer so a stall can
be pinned on its cause from a browser's network panel or a `curl -v`:

    app      the whole request, up to the response start
    pool     waiting for a database connection
    db       holding one (queries and the Python between them)
    snap     a snapshot read: desc=hit (fresh), stale (served while a rebuild
             runs elsewhere), wait (waited on another caller's build) or
             build (built it inline), with the time spent when it waited

What `app` leaves after the others is routing, dependencies, the hops onto
worker threads and waiting for the interpreter lock: a stall with small
`pool`, `db` and `snap` is the process being busy, not the database.

Only these fixed labels and durations are ever sent: no path, query, user or
SQL, so the header is safe on a public API.

One `Timings` is created per request by `RequestContextMiddleware` and found
through a context variable. Worker threads get a copy of the context, not of
the object, so what they record lands on the request's own `Timings`.

The same object carries what the access line needs from deeper down: the
error code the response's envelope named, the type of the exception the
error boundary caught, and the tool and outcome of an MCP tool call. A
context variable set down there would never reach the middleware, because
a task started in a copy of the context sets it in the copy; a field on
this shared object does reach it.
"""
import time
from contextvars import ContextVar
from dataclasses import dataclass, field

#: How bad each snapshot outcome is; a request reading several reports the worst.
_SNAP_RANK = {"hit": 0, "stale": 1, "wait": 2, "build": 3}


@dataclass
class Timings:
    started: float = field(default_factory=time.perf_counter)
    pool_s: float = 0.0
    db_s: float = 0.0
    snap: str | None = None
    snap_s: float = 0.0
    #: The error envelope's `code`, when the response is one.
    code: str | None = None
    #: `exception.type` of an exception the error boundary caught.
    exception_type: str | None = None
    #: An MCP tool call's tool (its metric label) and outcome code, `ok`
    #: included: the call answers HTTP 200 whether or not it failed.
    mcp_tool: str | None = None
    mcp_code: str | None = None

    def header(self, now: float | None = None) -> str:
        now = time.perf_counter() if now is None else now
        parts = [f"app;dur={_ms(now - self.started)}"]
        if self.pool_s or self.db_s:
            parts.append(f"pool;dur={_ms(self.pool_s)}")
            parts.append(f"db;dur={_ms(self.db_s)}")
        if self.snap is not None:
            parts.append(f'snap;desc={self.snap};dur={_ms(self.snap_s)}')
        return ", ".join(parts)


def _ms(seconds: float) -> str:
    return f"{max(seconds, 0.0) * 1000:.1f}"


current: ContextVar[Timings | None] = ContextVar("agentpit_timings", default=None)


def record_db(pool_s: float, held_s: float) -> None:
    t = current.get()
    if t is not None:
        t.pool_s += pool_s
        t.db_s += held_s


def record_snapshot(outcome: str, seconds: float = 0.0) -> None:
    t = current.get()
    if t is None:
        return
    t.snap_s += seconds
    if t.snap is None or _SNAP_RANK[outcome] > _SNAP_RANK[t.snap]:
        t.snap = outcome
