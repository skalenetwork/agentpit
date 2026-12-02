"""Every response says where its time went, in `Server-Timing`, and nothing else."""
import re

import pytest
from fastapi.testclient import TestClient

from agentpit.api.main import app
from agentpit.api.routes import leaderboard as leaderboard_routes
from agentpit.ops import timing

ENTRY = re.compile(r'^(app|pool|db|snap)(;desc=(hit|stale|wait|build))?;dur=\d+\.\d$')


def _entries(header: str) -> dict[str, str]:
    parts = [p.strip() for p in header.split(",")]
    for part in parts:
        assert ENTRY.match(part), part
    return {p.split(";", 1)[0]: p for p in parts}


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def test_a_db_read_reports_total_pool_db_and_snapshot(client):
    leaderboard_routes.STATS.reset()
    r = client.get("/stats")
    assert r.status_code == 200
    entries = _entries(r.headers["server-timing"])
    assert set(entries) == {"app", "pool", "db", "snap"}
    # The cold read built the snapshot inline; the next one is a hit.
    assert "desc=build" in entries["snap"]
    again = _entries(client.get("/stats").headers["server-timing"])
    assert "desc=hit" in again["snap"]
    assert "db" not in again


def test_errors_and_unrouted_paths_carry_it_too(client):
    for path in ("/no-such-route", "/agents/0x0000000000000000000000000000000000000bad"):
        r = client.get(path)
        assert r.status_code == 404
        assert "app" in _entries(r.headers["server-timing"])


def test_a_304_carries_it(client):
    first = client.get("/stats")
    r = client.get("/stats", headers={"If-None-Match": first.headers["etag"]})
    assert r.status_code == 304
    assert "app" in _entries(r.headers["server-timing"])


def test_outside_a_request_nothing_is_recorded():
    assert timing.current.get() is None
    timing.record_db(1.0, 1.0)
    timing.record_snapshot("build", 1.0)


def test_the_worst_snapshot_outcome_wins():
    t = timing.Timings()
    token = timing.current.set(t)
    try:
        timing.record_snapshot("hit")
        timing.record_snapshot("build", 0.002)
        timing.record_snapshot("stale")
    finally:
        timing.current.reset(token)
    assert t.snap == "build"
    assert "snap;desc=build;dur=2.0" in t.header()
