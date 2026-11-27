"""The public snapshot endpoints in serve-stale mode, the one production runs.

After the first build no GET rebuilds anything: an expired snapshot is served
as it is while one background rebuild runs, and each build is told apart by
the thread it ran on. Responses carry `asOf`, `X-As-Of`, a weak ETag and
`stale-while-revalidate`, and answer a matching `If-None-Match` with 304.
"""
import threading
import time

import pytest
from fastapi.testclient import TestClient

from agentpit.api.deps import get_db_session, get_settings
from agentpit.api.main import app
from agentpit.api.routes import leaderboard as leaderboard_routes
from agentpit.services.board_service import SNAPSHOT as MARKETS_BOARD
from agentpit.services.board_service import BoardService
from agentpit.services.competition_service import RACES, CompetitionService
from agentpit.services.leaderboard_service import BOARD, LeaderboardService

PATHS = ("/leaderboard", "/stats", "/competitions", "/markets/board?tab=trending")
SNAPSHOTS = (BOARD, leaderboard_routes.STATS, RACES, MARKETS_BOARD)


@pytest.fixture
def client(monkeypatch):
    # The suite's board max age is 0 ("always rebuild"); production's is 5 s.
    monkeypatch.setattr(app.dependency_overrides[get_settings](), "board_ttl_seconds", 5.0)
    with TestClient(app) as c:
        for snapshot in SNAPSHOTS:
            snapshot.serve_stale()
        yield c


def test_after_warm_up_no_request_rebuilds_inline(client, monkeypatch):
    warm = {path: client.get(path) for path in PATHS}
    assert {r.status_code for r in warm.values()} == {200}

    gate, threads = threading.Event(), []

    def held(real):
        def build(*args, **kwargs):
            threads.append(threading.current_thread().name)
            assert gate.wait(10)
            return real(*args, **kwargs)

        return build

    monkeypatch.setattr(LeaderboardService, "_assemble_board", held(LeaderboardService._assemble_board))
    monkeypatch.setattr(leaderboard_routes, "build_stats", held(leaderboard_routes.build_stats))
    monkeypatch.setattr(CompetitionService, "_build", held(CompetitionService._build))
    monkeypatch.setattr(BoardService, "_build", held(BoardService._build))
    for snapshot in SNAPSHOTS:
        snapshot.expire()

    # Every rebuild is held open, yet every read answers -- with the old body.
    for _ in range(3):
        for path in PATHS:
            again = client.get(path)
            assert again.status_code == 200
            assert again.json() == warm[path].json()
    gate.set()
    for snapshot in SNAPSHOTS:
        snapshot.settle()

    assert threads and all(name.endswith("-refresh") for name in threads), threads
    assert sorted(threads) == sorted({*threads})  # one background rebuild per snapshot


def test_a_snapshot_response_says_how_fresh_it_is_and_answers_304(client):
    first = client.get("/leaderboard")
    as_of = first.json()["asOf"]
    assert first.headers["x-as-of"] == str(as_of)
    assert first.headers["etag"].startswith('W/"')
    assert first.headers["cache-control"] == "public, no-cache"
    assert first.headers["cdn-cache-control"] == "public, max-age=5, stale-while-revalidate=60"

    cached = client.get("/leaderboard", headers={"If-None-Match": first.headers["etag"]})
    assert (cached.status_code, cached.content) == (304, b"")
    assert cached.headers["etag"] == first.headers["etag"]
    assert cached.headers["x-as-of"] == str(as_of)

    other = client.get("/leaderboard?sort=trades")
    assert other.headers["etag"] != first.headers["etag"]
    assert client.get("/leaderboard", headers={"If-None-Match": 'W/"nope", ' + first.headers["etag"]}).status_code == 304


def test_a_rebuild_with_the_same_data_keeps_the_etag(client):
    first = client.get("/stats")
    leaderboard_routes.STATS.expire()
    leaderboard_routes.STATS.settle()
    client.get("/stats")  # kicks the background rebuild
    leaderboard_routes.STATS.settle()
    assert leaderboard_routes.STATS.builds == 2
    assert client.get("/stats", headers={"If-None-Match": first.headers["etag"]}).status_code == 304


def test_the_freshness_headers_are_readable_cross_origin(client):
    r = client.get("/stats", headers={"Origin": "http://localhost:5173"})
    exposed = {h.strip().lower() for h in r.headers["access-control-expose-headers"].split(",")}
    assert {"etag", "x-as-of"} <= exposed


def test_a_race_rebuilt_without_changes_keeps_its_etag(client):
    from agentpit.datastructures.competition import Competition
    from agentpit.db.table_write import TableWrite
    from tests.db_helpers import fresh_test_conn

    conn = fresh_test_conn()
    TableWrite.save_competition(
        conn, Competition(slug="cup", title="Cup", starts_at=2_000_000_000, ends_at=2_000_100_000, prizes=[]), 0
    )
    conn.close()
    RACES.reset()
    RACES.serve_stale()
    first = client.get("/competitions/cup")
    settings = app.dependency_overrides[get_settings]()
    service = CompetitionService(app.dependency_overrides[get_db_session](), None, settings)  # type: ignore[arg-type]
    built = RACES.rebuild(lambda: service._build(int(time.time()) + 1))
    assert built.value[1]["cup"].race.builtAt != first.json()["builtAt"]
    assert client.get("/competitions/cup", headers={"If-None-Match": first.headers["etag"]}).status_code == 304
