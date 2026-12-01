"""Every background loop the API starts runs under `supervise`.

The leaderboard and order-cleanup loops used to be bare tasks: one that died
stopped valuations or GTD expiry with nothing restarting it and nothing in the
logs after the one traceback. A unit test of `supervise` stays green even when
nothing calls it, so this asserts the wiring through the real lifespan.
"""
import asyncio

import pytest
from fastapi.testclient import TestClient

from agentpit.api import app as app_module
from agentpit.config import Settings


@pytest.fixture
def supervised(monkeypatch) -> list[str]:
    names: list[str] = []

    async def spy(name, factory, **_):
        names.append(name)
        await asyncio.Event().wait()  # never runs the loop itself

    monkeypatch.setattr(app_module, "supervise", spy)
    return names


def test_the_leaderboard_and_order_cleanup_loops_are_supervised(supervised):
    app = app_module.create_app(Settings(AGENTPIT_LEADERBOARD_ENABLED=True))  # type: ignore[call-arg]
    with TestClient(app):
        pass
    assert {"leaderboard", "competitions", "order cleanup", "live"} <= set(supervised)
