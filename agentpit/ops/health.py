"""Liveness, readiness and the numbers behind them.

`/healthz` is liveness: the process answers. It touches nothing, so a slow
database or chain can never get a healthy process restarted.

`/readyz` is readiness, read from a CACHE that `HealthProbe.run` refreshes in
the background every `health_probe_interval_seconds`. A request never does
I/O, so the endpoint cannot be used to hammer the database or the RPC, and it
answers in microseconds even while they are slow.

Only three things make /readyz answer 503, because 503 takes the process out
of rotation (and later, out of a blue/green switch) for reads and cancels
too:

* startup has not finished (the lifespan has not reached its `yield`);
* the process is draining for shutdown (`agentpit.ops.lifecycle`);
* the last probe could not reach the database, or the probe itself has not
  finished for 3 intervals (hung).

Everything else -- chain head age, Polymarket feed age, admin gas, settlement
backlog, snapshot ages -- marks its check `degraded` with a 200. A Polymarket
outage must not pull the whole API out of rotation; the feed kill switch
refuses orders on its own.

Snapshot ages
-------------
The perf/contract snapshot layer reports itself through
`agentpit.services.snapshot.snapshot_health()`, read here when that module
exists. Anything else cached can register directly:

Cached read models (the leaderboard board, competition races, /stats) report
their age here so /readyz and /metrics can show it without this module
knowing how they are built:

    from agentpit.ops.health import register_snapshot
    register_snapshot("board", lambda: service.board_age_seconds(), max_age_seconds=60)

`age_seconds` returns seconds since the snapshot was last rebuilt, or None
while it has never been built. It is called from the probe thread, so it must
be cheap and thread-safe (reading a timestamp is). Registering a name again
replaces the earlier entry.
"""
import asyncio
import logging
import threading
import time
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Any

from agentpit.config import Settings
from agentpit.liquidity import feed
from agentpit.onchain.deployment import is_disposable_chain
from agentpit.ops import lifecycle, metrics

log = logging.getLogger(__name__)

OK, DEGRADED, FAIL, OFF = "ok", "degraded", "fail", "off"

# A PENDING settlement older than this is a backlog worth a look: the
# settlement check runs every few seconds and receipts land in one or two
# blocks.
SETTLEMENT_STUCK_SECONDS = 300
# How long one probe step may block before it is reported as failed.
_STEP_TIMEOUT_SECONDS = 5.0


@dataclass(frozen=True)
class _Snapshot:
    age_seconds: Callable[[], float | None]
    max_age_seconds: float


_snapshots: dict[str, _Snapshot] = {}
_snapshots_lock = threading.Lock()


def register_snapshot(
    name: str, age_seconds: Callable[[], float | None], *, max_age_seconds: float
) -> None:
    with _snapshots_lock:
        _snapshots[name] = _Snapshot(age_seconds, max_age_seconds)


def unregister_snapshot(name: str) -> None:
    with _snapshots_lock:
        _snapshots.pop(name, None)


def _registered() -> dict[str, _Snapshot]:
    with _snapshots_lock:
        return dict(_snapshots)


def _snapshot_layer() -> dict[str, dict] | None:
    """The perf/contract snapshot layer's own report, when it is present:
    `agentpit.services.snapshot.snapshot_health()` ->
    {name: {"warm", "age_s", "max_age_s", "stale", "last_error", ...}}.
    Read through an import so this module works before and after it lands."""
    try:
        from agentpit.services.snapshot import snapshot_health  # type: ignore[import-not-found]
    except ImportError:
        return None
    return snapshot_health()


@dataclass
class Check:
    status: str
    detail: dict[str, Any] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        return {"status": self.status, **self.detail}


def _round(x: float | None, digits: int = 1) -> float | None:
    return None if x is None else round(x, digits)


class HealthProbe:
    """Owns the cached checks. One per app."""

    def __init__(self, settings: Settings, db=None, admin=None, clock=time.time):
        self._settings = settings
        self._db = db
        self._admin = admin
        self._clock = clock
        self._checks: dict[str, Check] = {}
        self._finished_at: float | None = None
        self._lock = threading.Lock()
        self._running = threading.Lock()
        # One worker per check, so a check stuck in I/O (web3 retries a slow
        # RPC for minutes) holds only its own worker. A check whose previous
        # run has not returned is reported, not started again.
        self._pool = ThreadPoolExecutor(max_workers=6, thread_name_prefix="health")
        self._snapshot_errors: dict[str, str | None] = {}
        self._pending: dict[str, Future] = {}

    # --- probing (background) ---------------------------------------

    async def run(self) -> None:
        interval = self._settings.health_probe_interval_seconds
        while True:
            await self.refresh_async()
            await asyncio.sleep(interval)

    async def refresh_async(self) -> None:
        # A probe still stuck in a previous step is not doubled up on: the
        # thread pool would fill with copies of the same hung call.
        if self._running.locked():
            log.warning("health probe still running from the last interval; skipping")
            return
        try:
            await asyncio.to_thread(self.refresh)
        except Exception:
            log.exception("health probe failed")

    def refresh(self) -> None:
        """Run every check in parallel, each bounded by the step timeout, so
        a refresh always finishes: one slow dependency degrades its own
        check and never makes the whole probe look hung."""
        steps = {
            "database": self._check_db,
            "chain": self._check_chain,
            "feed": self._check_feed,
            "admin_gas": self._check_gas,
            "settlement": self._check_settlement,
            "snapshots": self._check_snapshots,
        }
        with self._running:
            for name, fn in steps.items():
                running = self._pending.get(name)
                if running is None or running.done():
                    self._pending[name] = self._pool.submit(self._step, fn)
            deadline = time.monotonic() + _STEP_TIMEOUT_SECONDS + 1
            checks: dict[str, Check] = {}
            for name, future in self._pending.items():
                try:
                    checks[name] = future.result(timeout=max(0.0, deadline - time.monotonic()))
                except TimeoutError:
                    log.warning("health check %s did not answer in time", name)
                    checks[name] = Check(FAIL, {"error": "timeout"})
            with self._lock:
                self._checks = checks
                self._finished_at = self._clock()
        self._export()

    def _step(self, fn: Callable[[], Check]) -> Check:
        try:
            return fn()
        except Exception as exc:  # each check reports its own failure
            log.warning("health check %s failed: %s", fn.__name__, exc)
            return Check(FAIL, {"error": type(exc).__name__})

    def _check_db(self) -> Check:
        if self._db is None:
            return Check(OFF)
        started = time.monotonic()
        with self._db.probe(_STEP_TIMEOUT_SECONDS) as conn:
            conn.execute("SELECT 1").fetchone()
        return Check(OK, {"latency_ms": round((time.monotonic() - started) * 1000, 1)})

    def _check_chain(self) -> Check:
        if self._admin is None:
            return Check(OFF)
        client = self._admin._client  # noqa: SLF001
        block = client.web3.eth.get_block("latest")
        age = max(0.0, self._clock() - int(block["timestamp"]))
        detail = {"block": int(block["number"]), "head_age_seconds": round(age, 1)}
        # A local anvil mines only when sent a transaction, so its head is
        # as old as the last test: report the age, judge nothing.
        if is_disposable_chain(client.deployment.chain_id):
            return Check(OK, detail)
        limit = self._settings.readyz_chain_head_max_age_seconds
        return Check(DEGRADED if age > limit else OK, {**detail, "max_age_seconds": limit})

    def _check_feed(self) -> Check:
        if not self._settings.liquidity_engine_enabled:
            return Check(OFF)
        threshold = self._settings.feed_stale_seconds
        age = feed.age_seconds()
        stalled = feed.stalled(threshold)
        detail = {
            "age_seconds": _round(age),
            "stale_after_seconds": threshold or None,
            "trading_paused": stalled,
        }
        if feed.HOUSE is None:
            return Check(DEGRADED, {**detail, "reason": "mirror not started"})
        return Check(DEGRADED if stalled else OK, detail)

    def _check_gas(self) -> Check:
        if self._admin is None:
            return Check(OFF)
        sender = self._admin._client.admin_sender  # noqa: SLF001
        state = sender.gas_state()
        balance = sender.admin_balance()
        detail = {
            "state": state,
            "balance_native": None if balance is None else round(balance / 1e18, 6),
        }
        return Check(OK if state in ("ok", "unknown") else DEGRADED, detail)

    def _check_settlement(self) -> Check:
        if self._db is None:
            return Check(OFF)
        with self._db.probe(_STEP_TIMEOUT_SECONDS) as conn:
            row = conn.execute(
                "SELECT COUNT(*) AS n, MIN(MATCH_TIME) AS oldest FROM trades "
                "WHERE STATUS = 'PENDING'"
            ).fetchone()
        pending = int(row["n"])
        oldest = None if row["oldest"] is None else max(0, int(self._clock()) - int(row["oldest"]))
        status = DEGRADED if oldest is not None and oldest > SETTLEMENT_STUCK_SECONDS else OK
        return Check(status, {"pending": pending, "oldest_age_seconds": oldest})

    def _log_snapshot_error(self, name: str, error: str | None) -> None:
        """The full text goes to the server log, once per change."""
        if self._snapshot_errors.get(name) == error:
            return
        self._snapshot_errors[name] = error
        if error:
            log.warning("snapshot %s refresh failing: %s", name, error)
        else:
            log.info("snapshot %s refreshing again", name)

    def _check_snapshots(self) -> Check:
        items: dict[str, dict] = {}
        worst = OK
        for name, snap in sorted((_snapshot_layer() or {}).items()):
            stale = not snap.get("warm") or bool(snap.get("stale"))
            error = snap.get("last_error")
            self._log_snapshot_error(name, error)
            items[name] = {
                "status": DEGRADED if stale else OK,
                "age_seconds": _round(snap.get("age_s")),
                "max_age_seconds": snap.get("max_age_s"),
                # /readyz is public: whether the last refresh failed, never
                # the exception text (it can name tables, hosts, values).
                **({"refresh_failing": True} if error else {}),
            }
            if stale:
                worst = DEGRADED
        for name, snap in sorted(_registered().items()):
            try:
                age = snap.age_seconds()
            except Exception as exc:
                items[name] = {"status": FAIL, "error": type(exc).__name__}
                worst = DEGRADED
                continue
            stale = age is None or age > snap.max_age_seconds
            items[name] = {
                "status": DEGRADED if stale else OK,
                "age_seconds": _round(age),
                "max_age_seconds": snap.max_age_seconds,
            }
            if stale:
                worst = DEGRADED
        return Check(worst if items else OFF, {"items": items})

    # --- reading (requests) -----------------------------------------

    def report(self) -> tuple[bool, dict[str, Any]]:
        """(ready, body) from the cache. Never does I/O."""
        now = self._clock()
        with self._lock:
            checks = dict(self._checks)
            finished = self._finished_at
        probe_age = None if finished is None else now - finished
        hung = probe_age is None or probe_age > 3 * self._settings.health_probe_interval_seconds
        db = checks.get("database")
        reasons = []
        if not lifecycle.ready():
            reasons.append("starting" if not lifecycle.draining() else "draining")
        if lifecycle.draining() and "draining" not in reasons:
            reasons.append("draining")
        if hung:
            reasons.append("probe not run yet" if finished is None else "probe hung")
        if db is not None and db.status == FAIL:
            reasons.append("database unreachable")
        ready = not reasons
        degraded = [n for n, c in checks.items() if c.status in (DEGRADED, FAIL)]
        body: dict[str, Any] = {
            "status": "fail" if not ready else ("degraded" if degraded else "ok"),
            "ready": ready,
            "checked_at": None if finished is None else int(finished),
            "probe_age_seconds": _round(probe_age),
            "checks": {n: c.as_dict() for n, c in checks.items()},
        }
        if reasons:
            body["reasons"] = reasons
        if degraded:
            body["degraded"] = degraded
        return ready, body

    def _export(self) -> None:
        with self._lock:
            checks = dict(self._checks)
        db = checks.get("database")
        metrics.DB_UP.set(1 if db is not None and db.status == OK else 0)
        chain = checks.get("chain")
        if chain is not None and "head_age_seconds" in chain.detail:
            metrics.CHAIN_HEAD_AGE.set(chain.detail["head_age_seconds"])
            metrics.CHAIN_HEAD.set(chain.detail["block"])
        else:
            metrics.CHAIN_HEAD_AGE.set(-1)
        age = feed.age_seconds() if self._settings.liquidity_engine_enabled else None
        metrics.FEED_AGE.set(-1 if age is None else age)
        metrics.FEED_STALLED.set(
            1 if self._settings.liquidity_engine_enabled
            and feed.stalled(self._settings.feed_stale_seconds) else 0
        )
        gas = checks.get("admin_gas")
        if gas is not None and "state" in gas.detail and self._admin is not None:
            metrics.ADMIN_GAS_STATE.set(metrics.GAS_STATES.get(gas.detail["state"], -1))
            balance = self._admin._client.admin_sender.admin_balance()  # noqa: SLF001
            metrics.ADMIN_GAS_BALANCE.set(-1 if balance is None else balance)
        settlement = checks.get("settlement")
        if settlement is not None and "pending" in settlement.detail:
            metrics.SETTLEMENT_BACKLOG.set(settlement.detail["pending"])
            metrics.SETTLEMENT_OLDEST_AGE.set(settlement.detail["oldest_age_seconds"] or 0)
        snaps = checks.get("snapshots")
        for name, item in (snaps.detail.get("items", {}) if snaps else {}).items():
            age = item.get("age_seconds")
            metrics.SNAPSHOT_AGE.labels(name).set(-1 if age is None else age)
        ready, _ = self.report()
        metrics.READY.set(1 if ready else 0)
        self._export_markets()

    def _export_markets(self) -> None:
        # The loop mutates these dicts while this thread reads: iterate copies.
        # Tradable is what the board counts: a seeded, uncrossed two-sided book.
        house = feed.HOUSE if self._settings.liquidity_engine_enabled else None
        if house is None:
            metrics.MARKETS_SYNCED.set(-1)
            metrics.MARKETS_TRADABLE.set(-1)
            return
        state = house.state
        metrics.MARKETS_SYNCED.set(len(state.by_market))
        metrics.MARKETS_TRADABLE.set(sum(
            1 for rep in tuple(state.replicas.values())
            if (snap := rep.snapshot()) is not None and snap.bids and snap.asks
        ))

    def export_probe_age(self) -> None:
        """Called at scrape time: the one gauge that must be fresh then."""
        with self._lock:
            finished = self._finished_at
        metrics.PROBE_AGE.set(-1 if finished is None else self._clock() - finished)
