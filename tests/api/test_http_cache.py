"""Public reads not served from a snapshot get a body ETag, 304s and
stale-while-revalidate; reads that depend on the caller get no-store; routes
that set their own caching, and errors, are left alone."""
from fastapi.testclient import TestClient

from agentpit.api.deps import get_current_user
from agentpit.api.main import app
from agentpit.services.event_service import EventService


def test_a_public_read_gets_an_etag_and_answers_304(monkeypatch):
    monkeypatch.setattr(EventService, "list_events_gamma", lambda self, **kw: [])
    with TestClient(app) as client:
        first = client.get("/events?limit=5")
        assert first.status_code == 200
        assert first.headers["cache-control"] == "public, no-cache"
        assert first.headers["cdn-cache-control"] == "public, max-age=5, stale-while-revalidate=60"
        etag = first.headers["etag"]
        assert etag.startswith('W/"')
        again = client.get("/events?limit=5", headers={"If-None-Match": etag, "Origin": "http://localhost:5173"})
        assert (again.status_code, again.content, again.headers["etag"]) == (304, b"", etag)
        assert again.headers["access-control-allow-origin"] == "http://localhost:5173"
        assert client.get("/events?limit=5", headers={"If-None-Match": 'W/"other"'}).status_code == 200


def test_an_error_and_a_snapshot_route_keep_their_own_headers():
    with TestClient(app) as client:
        missing = client.get("/events/no-such-event")
        board = client.get("/leaderboard")
    assert missing.status_code == 404 and "etag" not in missing.headers
    assert board.headers["cache-control"] == "public, no-cache"
    assert board.headers["cdn-cache-control"] == "public, max-age=5, stale-while-revalidate=60"
    assert board.headers["x-as-of"]


def test_a_read_that_depends_on_the_caller_is_never_stored():
    previous = app.dependency_overrides.get(get_current_user)
    app.dependency_overrides[get_current_user] = lambda: _Nobody()
    try:
        with TestClient(app) as client:
            r = client.get("/me/agents")
    finally:
        app.dependency_overrides[get_current_user] = previous
    assert (r.status_code, r.headers["cache-control"], "etag" in r.headers) == (200, "private, no-store", False)


class _Nobody:
    workos_user_id = None
