"""/healthz, /readyz and the health probe behind them.

The probe is driven by hand (`refresh()`) wherever a test needs a known
state: the background loop the lifespan starts would race the assertions.
"""
import json
import time
from types import SimpleNamespace

import psycopg
import pytest
from fastapi.testclient import TestClient

from agentpit.api.main import app
from agentpit.config import Settings
from agentpit.liquidity import feed
from agentpit.ops import health, lifecycle, metrics
from agentpit.ops.health import HealthProbe, register_snapshot, unregister_snapshot
from tests.db_helpers import TEST_DSN


@pytest.fixture
def client():
    with TestClient(app) as c:
        app.state.health_probe.refresh()
        yield c


def test_healthz_is_ok_and_touches_nothing(client):
    r = client.get("/healthz")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "draining": False}
    assert r.headers["cache-control"] == "no-store"


def test_readyz_reports_every_check_against_the_real_stack(client):
    r = client.get("/readyz")
    body = r.json()
    assert r.status_code == 200, body
    assert body["ready"] is True
    assert set(body["checks"]) == {
        "database", "chain", "feed", "admin_gas", "settlement", "snapshots",
    }
    assert body["checks"]["database"]["status"] == "ok"
    # anvil: the head is reported, its age judged by nothing
    assert body["checks"]["chain"]["status"] == "ok"
    assert body["checks"]["chain"]["block"] >= 0
    # the suite runs with LIQUIDITY_ENGINE=false
    assert body["checks"]["feed"]["status"] == "off"
    assert body["checks"]["settlement"] == {
        "status": "ok", "pending": 0, "oldest_age_seconds": None,
    }


def test_readyz_is_503_while_draining_and_healthz_says_so(client):
    lifecycle.start_draining("test")
    try:
        r = client.get("/readyz")
        assert r.status_code == 503
        assert "draining" in r.json()["reasons"]
        assert client.get("/healthz").json()["draining"] is True
    finally:
        lifecycle.reset()
        lifecycle.mark_ready()


def test_readyz_is_503_before_startup_finishes(client):
    lifecycle.reset()
    try:
        r = client.get("/readyz")
        assert r.status_code == 503
        assert r.json()["reasons"] == ["starting"]
    finally:
        lifecycle.mark_ready()


def test_a_pending_settlement_shows_as_backlog_and_degrades_when_old(client):
    with psycopg.connect(TEST_DSN, autocommit=True) as c:
        c.execute(
            "INSERT INTO trades (TRADE_ID, STATUS, MATCH_TIME) VALUES ('t1', 'PENDING', %s)",
            (int(time.time()) - health.SETTLEMENT_STUCK_SECONDS - 5,),
        )
    app.state.health_probe.refresh()
    body = client.get("/readyz").json()
    assert body["checks"]["settlement"]["status"] == "degraded"
    assert body["checks"]["settlement"]["pending"] == 1
    # degraded is still ready: a settlement backlog must not pull reads
    assert body["ready"] is True and body["status"] == "degraded"
    # (the snapshot layer may also be cold in a test process)
    assert "settlement" in body["degraded"]


# --- the probe on its own ----------------------------------------------------


class _Db:
    def __init__(self, fail: bool = False):
        self.fail = fail

    def probe(self, timeout_s):
        db = self

        class _Ctx:
            def __enter__(self):
                if db.fail:
                    raise ConnectionError("no database")
                return SimpleNamespace(
                    execute=lambda *_a: SimpleNamespace(
                        fetchone=lambda: {"n": 0, "oldest": None}
                    )
                )

            def __exit__(self, *exc):
                return False

        return _Ctx()


def _admin(*, head_ts: float, chain_id: int = 1187947933, gas: str = "ok"):
    sender = SimpleNamespace(gas_state=lambda: gas, admin_balance=lambda: 5 * 10**18)
    web3 = SimpleNamespace(
        eth=SimpleNamespace(get_block=lambda _tag: {"number": 42, "timestamp": head_ts})
    )
    return SimpleNamespace(
        _client=SimpleNamespace(
            web3=web3, deployment=SimpleNamespace(chain_id=chain_id), admin_sender=sender
        )
    )


@pytest.fixture
def ready_process():
    lifecycle.reset()
    lifecycle.mark_ready()
    yield
    lifecycle.reset()


def _probe(now=1_000_000.0, **kw) -> HealthProbe:
    settings = Settings(**{"liquidity_engine_enabled": False, **kw.pop("settings", {})})
    return HealthProbe(settings, kw.pop("db", _Db()), kw.pop("admin", None), clock=lambda: now)


def test_an_unreachable_database_makes_the_process_unready(ready_process):
    probe = _probe(db=_Db(fail=True))
    probe.refresh()
    ready, body = probe.report()
    assert not ready
    assert body["checks"]["database"] == {"status": "fail", "error": "ConnectionError"}
    assert "database unreachable" in body["reasons"]


def test_an_old_chain_head_degrades_but_stays_ready(ready_process):
    now = 1_000_000.0
    probe = _probe(now, admin=_admin(head_ts=now - 600))
    probe.refresh()
    ready, body = probe.report()
    assert ready
    assert body["checks"]["chain"]["status"] == "degraded"
    assert body["checks"]["chain"]["head_age_seconds"] == 600


def test_a_low_admin_wallet_degrades(ready_process):
    now = 1_000_000.0
    probe = _probe(now, admin=_admin(head_ts=now, gas="low"))
    probe.refresh()
    _, body = probe.report()
    assert body["checks"]["admin_gas"] == {
        "status": "degraded", "state": "low", "balance_native": 5.0,
    }


def test_a_probe_that_stopped_finishing_makes_the_process_unready(ready_process):
    t = [1_000_000.0]
    settings = Settings(liquidity_engine_enabled=False, health_probe_interval_seconds=10)
    probe = HealthProbe(settings, _Db(), None, clock=lambda: t[0])
    probe.refresh()
    assert probe.report()[0]
    t[0] += 31
    ready, body = probe.report()
    assert not ready and "probe hung" in body["reasons"]


def test_feed_check_reports_a_stall(ready_process, monkeypatch):
    monkeypatch.setattr(feed, "HOUSE", SimpleNamespace(state=SimpleNamespace(
        by_asset={"pm-1": object()}, by_market={}, replicas={},
    )))
    monkeypatch.setattr(feed, "_last_event", 0.0)  # monotonic 0: long ago
    probe = _probe(settings={"liquidity_engine_enabled": True, "feed_stale_seconds": 60})
    probe.refresh()
    _, body = probe.report()
    assert body["checks"]["feed"]["status"] == "degraded"
    assert body["checks"]["feed"]["trading_paused"] is True


def test_markets_gauges_count_the_mirror_targets_and_two_sided_books(ready_process, monkeypatch):
    def book(snap):  # snapshot() is None for an unseeded or crossed book
        return SimpleNamespace(snapshot=lambda: snap)
    state = SimpleNamespace(
        by_asset={"a": 0, "b": 0, "c": 0, "d": 0},
        by_market={1: 0, 2: 0, 3: 0, 4: 0},
        replicas={
            "a": book(SimpleNamespace(bids=((1, 1),), asks=((2, 1),))),
            "b": book(SimpleNamespace(bids=((1, 1),), asks=())),
            "c": book(None),
            "d": book(SimpleNamespace(bids=(), asks=())),
        },
    )
    monkeypatch.setattr(feed, "HOUSE", SimpleNamespace(state=state))
    monkeypatch.setattr(feed, "_last_event", time.monotonic())
    sample = metrics.REGISTRY.get_sample_value
    _probe(settings={"liquidity_engine_enabled": True}).refresh()
    assert (sample("agentpit_markets_synced"), sample("agentpit_markets_tradable")) == (4, 1)
    _probe().refresh()  # the mirror is off
    assert (sample("agentpit_markets_synced"), sample("agentpit_markets_tradable")) == (-1, -1)


def test_snapshot_registry_reports_ages_and_stale_ones(ready_process):
    register_snapshot("fresh", lambda: 3.0, max_age_seconds=60)
    register_snapshot("old", lambda: 120.0, max_age_seconds=60)
    register_snapshot("never", lambda: None, max_age_seconds=60)
    try:
        probe = _probe()
        probe.refresh()
        _, body = probe.report()
        snaps = body["checks"]["snapshots"]
        assert snaps["status"] == "degraded"
        assert snaps["items"]["fresh"] == {"status": "ok", "age_seconds": 3.0, "max_age_seconds": 60}
        assert snaps["items"]["old"]["status"] == "degraded"
        assert snaps["items"]["never"] == {"status": "degraded", "age_seconds": None, "max_age_seconds": 60}
    finally:
        for name in ("fresh", "old", "never"):
            unregister_snapshot(name)


def test_a_broken_snapshot_callback_is_contained(ready_process):
    def boom():
        raise RuntimeError("x")

    register_snapshot("broken", boom, max_age_seconds=1)
    try:
        probe = _probe()
        probe.refresh()
        ready, body = probe.report()
        assert ready
        assert body["checks"]["snapshots"]["items"]["broken"] == {"status": "fail", "error": "RuntimeError"}
    finally:
        unregister_snapshot("broken")


def test_the_snapshot_layer_report_is_read_when_present(ready_process, monkeypatch):
    report = {
        "leaderboard": {"warm": True, "age_s": 3.14, "max_age_s": 5.0, "stale": False, "last_error": None},
        "races": {"warm": False, "age_s": None, "max_age_s": 15.0, "stale": False, "last_error": None},
        "stats": {"warm": True, "age_s": 400.0, "max_age_s": 30.0, "stale": True, "last_error": "boom"},
    }
    monkeypatch.setattr(health, "_snapshot_layer", lambda: report)
    probe = _probe()
    probe.refresh()
    ready, body = probe.report()
    items = body["checks"]["snapshots"]["items"]
    assert ready and body["checks"]["snapshots"]["status"] == "degraded"
    assert items["leaderboard"] == {"status": "ok", "age_seconds": 3.1, "max_age_seconds": 5.0}
    assert items["races"]["status"] == "degraded"
    assert items["stats"] == {"status": "degraded", "age_seconds": 400.0, "max_age_seconds": 30.0, "refresh_failing": True}
    assert "boom" not in json.dumps(body)


def test_a_hanging_chain_rpc_degrades_its_check_and_never_stalls_the_probe(ready_process, monkeypatch):
    import threading as _t

    release = _t.Event()
    admin = _admin(head_ts=1_000_000.0)
    admin._client.web3.eth.get_block = lambda _tag: release.wait(10) and {}
    monkeypatch.setattr(health, "_STEP_TIMEOUT_SECONDS", 0.2)
    probe = _probe(admin=admin)
    try:
        started = time.monotonic()
        probe.refresh()
        probe.refresh()  # the stuck call is not started a second time
        assert time.monotonic() - started < 3
        ready, body = probe.report()
        assert ready, body
        assert body["checks"]["chain"] == {"status": "fail", "error": "timeout"}
        assert body["checks"]["database"]["status"] == "ok"
    finally:
        release.set()
