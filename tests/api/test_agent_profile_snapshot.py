"""`GET /agents/{address}` from a per-agent snapshot, in serve-stale mode as production runs it."""
import pytest
from fastapi.testclient import TestClient

from agentpit.api.deps import get_settings
from agentpit.api.main import app
from agentpit.services.agent_profile import PROFILES
from agentpit.services.leaderboard_service import BOARD
from tests.api.test_agent_profile import _agent, _market, _no_chain  # noqa: F401  (autouse fixture)
from tests.db_helpers import fresh_test_conn


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(app.dependency_overrides[get_settings](), "board_ttl_seconds", 5.0)
    with TestClient(app) as c:
        BOARD.serve_stale()
        PROFILES.serve_stale()
        yield c


def _seed() -> str:
    conn = fresh_test_conn()
    _market(conn)
    address = _agent(conn, "Solo", 0.0, 1)
    conn.close()
    return address


def test_a_profile_is_built_once_then_served_with_an_etag_and_its_age(client):
    address = _seed()
    first = client.get(f"/agents/{address.lower()}")
    assert first.status_code == 200
    assert "snap;desc=build" in first.headers["server-timing"]
    second = client.get(f"/agents/{address}")
    assert second.content == first.content
    assert "snap;desc=hit" in second.headers["server-timing"]
    assert second.headers["etag"] == first.headers["etag"]
    assert int(second.headers["x-as-of"]) > 0
    assert second.headers["cache-control"] == "public, no-cache"
    assert "stale-while-revalidate=60" in second.headers["cdn-cache-control"]
    assert len(PROFILES) == 1

    again = client.get(f"/agents/{address}", headers={"If-None-Match": first.headers["etag"]})
    assert again.status_code == 304
    assert again.headers["x-as-of"] == second.headers["x-as-of"]
    # The body keeps the shape it had before snapshots: no asOf added.
    assert "asOf" not in first.json()


def test_an_address_not_on_the_board_is_a_404_and_is_not_kept(client):
    _seed()
    r = client.get("/agents/0x00000000000000000000000000000000000000ff")
    assert r.status_code == 404
    assert r.json()["code"] == "not_found"
    assert len(PROFILES) == 0
