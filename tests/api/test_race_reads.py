"""A race read is answered on the event loop whenever a build can be served as
it is, and takes a worker thread only when it must build the races."""
import time

import fastapi.dependencies.utils
import fastapi.routing
import pytest
from fastapi.testclient import TestClient

from agentpit.api.main import app
from agentpit.api.routes import competitions as competition_routes
from agentpit.api.snapshot_fastpath import FAST
from agentpit.datastructures.competition import Competition
from agentpit.db.table_write import TableWrite
from agentpit.services.competition_service import RACES
from tests.db_helpers import fresh_test_conn

DAY = 86_400
NOW = int(time.time())
RACE = Competition(slug="loop-race", title="Loop race", starts_at=NOW + 2 * DAY, ends_at=NOW + 5 * DAY, prizes=[])


@pytest.fixture
def hops(monkeypatch):
    """Every hop onto a worker thread: FastAPI's for a sync route or
    dependency, and the race routes' own for a build."""
    calls: list[str] = []
    for module in (fastapi.routing, fastapi.dependencies.utils, competition_routes):
        real = module.run_in_threadpool

        async def counted(func, *args, _real=real, **kwargs):
            calls.append(getattr(func, "__name__", repr(func)))
            return await _real(func, *args, **kwargs)

        monkeypatch.setattr(module, "run_in_threadpool", counted)
    return calls


def _race_with_an_entrant() -> str:
    """Save the race and enter one agent; its address. Inside the client,
    after the startup sync of the competitions folder."""
    conn = fresh_test_conn()
    TableWrite.save_competition(conn, RACE, NOW)
    user_id, account, _ = TableWrite.create_user(conn, None, None, owner_workos_id="owner_a")
    TableWrite.enter_competition(conn, RACE.slug, "owner_a", user_id, NOW - 9 * DAY, False)
    conn.close()
    return account.address


def _fresh(client: TestClient, path: str):
    """GET `path` past the fast path, so the route itself answers."""
    FAST.clear()
    return client.get(path)


def test_a_warm_race_read_takes_no_worker_thread(hops):
    with TestClient(app) as client:
        entrant = _race_with_an_entrant()
        paths = (
            "/competitions",
            f"/competitions/{RACE.slug}",
            f"/competitions/{RACE.slug}?agent={entrant.lower()}",
            f"/competitions/{RACE.slug}?agent=0x{'ab' * 20}",
        )
        RACES.serve_stale()
        cold = _fresh(client, paths[1])
        assert cold.status_code == 200
        assert hops == ["races_snapshot"], "the first read builds, on a worker thread"
        hops.clear()

        missing = _fresh(client, "/competitions/no-such-race")
        warm = {path: _fresh(client, path) for path in paths}
        # The last read went through the route; its answer is kept for the next one.
        remembered = FAST.lookup(f"/competitions/{RACE.slug}", f"agent=0x{'ab' * 20}".encode())
    assert hops == []
    assert remembered is not None, "the route's answer is kept for the fast path"
    assert {r.status_code for r in warm.values()} == {200}
    assert missing.status_code == 404
    assert all("snap;desc=hit" in r.headers["server-timing"] for r in warm.values())
    assert warm[paths[1]].content == cold.content
    assert warm[paths[3]].content == cold.content
    mine = warm[paths[2]].json()
    assert mine["line"] != cold.json()["line"]
    assert [line["address"] for line in mine["series"]["lines"]] == [entrant]
    assert RACE.slug in [c["slug"] for c in warm[paths[0]].json()["competitions"]]


def test_a_due_race_read_serves_the_last_build_and_rebuilds_off_the_loop(hops):
    with TestClient(app) as client:
        _race_with_an_entrant()
        RACES.serve_stale()
        first = _fresh(client, f"/competitions/{RACE.slug}")
        built = RACES.builds
        RACES.expire()
        hops.clear()

        stale = _fresh(client, f"/competitions/{RACE.slug}")
        RACES.settle()
    assert hops == []
    assert "snap;desc=stale" in stale.headers["server-timing"]
    assert stale.content == first.content
    assert RACES.builds == built + 1, "one background rebuild"


def test_an_inline_race_read_builds_on_a_worker_thread_only_when_due(hops):
    with TestClient(app) as client:
        _race_with_an_entrant()
        first = _fresh(client, f"/competitions/{RACE.slug}")
        fresh = _fresh(client, f"/competitions/{RACE.slug}")
        RACES.expire()
        rebuilt = _fresh(client, f"/competitions/{RACE.slug}")
    assert {first.status_code, fresh.status_code, rebuilt.status_code} == {200}
    assert hops == ["races_snapshot", "races_snapshot"]
    assert "snap;desc=build" in rebuilt.headers["server-timing"]
