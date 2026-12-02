"""A repeated snapshot GET is answered on the event loop while its builds are fresh."""
import fastapi.dependencies.utils
import fastapi.routing
import pytest
from fastapi.testclient import TestClient

from agentpit.api.deps import get_settings
from agentpit.api.main import app
from agentpit.api.routes import leaderboard as leaderboard_routes
from agentpit.api.snapshot_fastpath import FAST, FastPath
from agentpit.services.board_service import SNAPSHOT as MARKETS_BOARD
from agentpit.services.competition_service import RACES
from agentpit.services.leaderboard_service import BOARD
from agentpit.services.snapshot import Rendered

PATHS = ("/leaderboard", "/leaderboard?limit=10", "/stats", "/competitions", "/markets/board?tab=trending", "/pages/home")


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(app.dependency_overrides[get_settings](), "board_ttl_seconds", 5.0)
    FAST.clear()
    with TestClient(app) as c:
        for snapshot in (BOARD, leaderboard_routes.STATS, RACES, MARKETS_BOARD):
            snapshot.serve_stale()
        yield c
    FAST.clear()


@pytest.fixture
def hops(monkeypatch):
    """Every hop onto a worker thread FastAPI makes, for a route or a dependency."""
    calls: list[str] = []
    for module in (fastapi.routing, fastapi.dependencies.utils):
        real = module.run_in_threadpool

        async def counted(func, *args, _real=real, **kwargs):
            calls.append(getattr(func, "__name__", repr(func)))
            return await _real(func, *args, **kwargs)

        monkeypatch.setattr(module, "run_in_threadpool", counted)
    return calls


def test_a_warm_snapshot_get_takes_no_worker_thread(client, hops):
    first = {path: client.get(path) for path in PATHS}
    assert {r.status_code for r in first.values()} == {200}
    assert hops, "the first answers come from the routes"
    hops.clear()
    for path in PATHS:
        again = client.get(path)
        assert again.content == first[path].content
        assert again.headers["etag"] == first[path].headers["etag"]
        assert again.headers["x-as-of"] == first[path].headers["x-as-of"]
        assert again.headers["cache-control"] == first[path].headers["cache-control"]
        assert "snap;desc=hit" in again.headers["server-timing"]
        assert again.headers["x-request-id"]
    assert hops == []


def test_a_fast_answer_still_says_304_and_carries_cors(client, hops):
    first = client.get("/stats")
    hops.clear()
    r = client.get("/stats", headers={"If-None-Match": first.headers["etag"], "Origin": "http://localhost:5173"})
    assert (r.status_code, r.content) == (304, b"")
    assert r.headers["x-as-of"] == first.headers["x-as-of"]
    assert "x-as-of" in r.headers["access-control-expose-headers"].lower()
    assert hops == []


def test_a_new_build_goes_back_to_the_route(client, hops):
    client.get("/stats")
    leaderboard_routes.STATS.expire()
    hops.clear()
    client.get("/stats")  # due: served stale by the route, which starts a rebuild
    assert hops
    leaderboard_routes.STATS.settle()
    hops.clear()
    client.get("/stats")  # the new build, remembered afresh
    assert hops
    hops.clear()
    client.get("/stats")
    assert hops == []


def test_a_query_whose_body_no_build_keeps_is_not_remembered(client):
    client.get("/leaderboard?limit=500")  # past MAX_CACHED_LIMIT: rendered per request
    client.get("/pages/home?utm_source=x")  # a page is composed per request
    assert len(FAST) == 0
    client.get("/leaderboard?limit=10")
    client.get("/pages/home")
    assert len(FAST) == 2


def test_heads_and_errors_are_never_remembered(client):
    assert client.head("/stats").status_code in (200, 405)
    assert client.get("/competitions/no-such-race").status_code == 404
    assert len(FAST) == 0


def test_the_store_is_bounded_by_entries_and_bytes():
    class _Snap:
        def fresh(self, version, max_age, now=None):
            return True

    class _Read:
        snapshot, version, max_age = _Snap(), 1, None

        def fresh(self, now=None):
            return True

        def keeps(self, rendered):
            return True

    class _Request:
        def __init__(self, path):
            self.scope = {"method": "GET", "path": path, "query_string": b""}

    from agentpit.services import snapshot

    store = FastPath(max_entries=3, max_bytes=16 * 100)
    token = snapshot._reads.set([_Read()])  # type: ignore[list-item]
    try:
        _fill(store, _Request)
    finally:
        snapshot._reads.reset(token)


def _fill(store, _Request):
    for k in range(5):
        store.remember(_Request(f"/p{k}"), Rendered(body=b"x" * 10, etag="e"), {})  # type: ignore[arg-type]
    assert len(store) == 3 and store.lookup("/p0", b"") is None and store.lookup("/p4", b"") is not None
    store.remember(_Request("/big"), Rendered(body=b"x" * 101, etag="e"), {})  # type: ignore[arg-type]
    assert store.lookup("/big", b"") is None  # over a sixteenth of the budget
    for k in range(5, 9):
        store.remember(_Request(f"/p{k}"), Rendered(body=b"x" * 90, etag="e"), {})  # type: ignore[arg-type]
    assert sum(store.lookup(f"/p{k}", b"") is not None for k in range(9)) <= 3
