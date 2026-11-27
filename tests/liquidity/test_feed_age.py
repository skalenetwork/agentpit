"""The kill switch's input: the feed's own clock of the last Polymarket event.

Every order is refused once `feed.stalled()` says so, so the one thing that
must hold is that a real connection receiving a real frame moves the clock.
"""
import asyncio
import json
import time
from types import SimpleNamespace

import pytest

from agentpit.liquidity import feed
from agentpit.liquidity.feed import FeedConnection, MirrorState


class _FakeWs:
    def __init__(self, frames):
        self._frames = list(frames)
        self.sent = []

    async def send(self, msg):
        self.sent.append(msg)

    async def recv(self):
        if self._frames:
            return self._frames.pop(0)
        await asyncio.sleep(3600)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


def test_a_frame_from_polymarket_moves_the_feed_clock(monkeypatch):
    frame = json.dumps({"event_type": "book", "asset_id": "pm-1", "bids": [], "asks": []})
    monkeypatch.setattr(feed, "connect", lambda *_a, **_k: _FakeWs([frame]))
    monkeypatch.setattr(feed, "_last_event", None)

    async def scenario():
        conn = FeedConnection(MirrorState([]), watchdog_seconds=60)
        task = asyncio.create_task(conn.run())
        for _ in range(200):
            if feed.age_seconds() is not None:
                break
            await asyncio.sleep(0.01)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(scenario())
    age = feed.age_seconds()
    assert age is not None and age < 5


def test_a_frame_that_is_not_an_event_does_not(monkeypatch):
    monkeypatch.setattr(feed, "connect", lambda *_a, **_k: _FakeWs(["PONG"]))
    monkeypatch.setattr(feed, "_last_event", None)

    async def scenario():
        task = asyncio.create_task(FeedConnection(MirrorState([]), watchdog_seconds=60).run())
        await asyncio.sleep(0.1)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(scenario())
    assert feed.age_seconds() is None


def _house(targets: int):
    return SimpleNamespace(state=SimpleNamespace(by_asset={f"pm-{i}": None for i in range(targets)}))


def test_stalled_rules(monkeypatch):
    monkeypatch.setattr(feed, "_last_event", time.monotonic() - 120)
    monkeypatch.setattr(feed, "HOUSE", None)
    assert not feed.stalled(60)                     # no mirror
    monkeypatch.setattr(feed, "HOUSE", _house(0))
    assert not feed.stalled(60)                     # nothing subscribed: silent by design
    monkeypatch.setattr(feed, "HOUSE", _house(3))
    assert feed.stalled(60)
    assert not feed.stalled(0)                      # switched off
    monkeypatch.setattr(feed, "_last_event", time.monotonic())
    assert not feed.stalled(60)
