"""The snapshot refresher as production runs it: AGENTPIT_SNAPSHOT_REFRESH on.

The rest of the suite runs with it off (tests/conftest.py), so without this
the startup pre-warm, the serve-stale switch and the shutdown would never run
in CI. Builds the app with refresh on, waits for every snapshot to be warm,
reads the landing endpoints, and leaves no refresher behind."""
import threading
import time

from fastapi.testclient import TestClient

from agentpit.api import app as app_module
from agentpit.api.routes import leaderboard as leaderboard_routes
from agentpit.config import Settings
from agentpit.services.board_service import SNAPSHOT as MARKETS_BOARD
from agentpit.services.competition_service import RACES
from agentpit.services.leaderboard_service import BOARD
from agentpit.services.snapshot import snapshot_health

PATHS = ("/leaderboard", "/stats", "/competitions", "/markets/board?tab=trending")
WARM_WITHIN_S = 30


def _refreshers() -> list[threading.Thread]:
    return [t for t in threading.enumerate() if t.name.endswith("-refresh") and t.is_alive()]


def test_refresh_prewarms_serves_and_shuts_down_cleanly():
    app = app_module.create_app(Settings(AGENTPIT_SNAPSHOT_REFRESH=True))  # type: ignore[call-arg]
    with TestClient(app) as client:
        deadline = time.monotonic() + WARM_WITHIN_S
        while not all(s["warm"] for s in snapshot_health().values()):
            assert time.monotonic() < deadline, snapshot_health()
            time.sleep(0.05)
        health = snapshot_health()
        assert {"leaderboard", "races", "stats", "markets_board"} <= set(health)
        assert all(s["serve_stale"] and s["last_error"] is None for s in health.values()), health
        for path in PATHS:
            r = client.get(path)
            assert r.status_code == 200, (path, r.text)
            assert r.headers["x-as-of"]
    # Shutdown cancelled the loop and switched reads back to inline.
    for snapshot in (BOARD, RACES, leaderboard_routes.STATS, MARKETS_BOARD):
        snapshot.settle()
    assert not _refreshers()
    assert not any(s._serve_stale for s in (BOARD, RACES, leaderboard_routes.STATS))
