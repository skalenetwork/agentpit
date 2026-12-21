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
from agentpit.ops import metrics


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


def test_the_lag_behind_polymarket_counts_the_newest_price_change_and_skips_books():
    def seen():
        sample = metrics.REGISTRY.get_sample_value
        return sample("agentpit_feed_lag_seconds_count"), sample("agentpit_feed_lag_seconds_sum")

    now = 1_800_000_000.0
    ms = lambda ago: str(int((now - ago) * 1000))  # noqa: E731
    count, total = seen()
    feed.observe_lag([
        {"event_type": "book", "timestamp": ms(3600)},  # a quiet book's last change
        {"event_type": "price_change", "timestamp": ms(2.0)},
        {"event_type": "price_change", "timestamp": ms(0.5)},
        {"event_type": "price_change", "timestamp": "junk"},
    ], now)
    after = seen()
    assert after[0] - count == 1
    assert after[1] - total == pytest.approx(0.5, abs=0.01)
    feed.observe_lag([{"event_type": "book", "timestamp": ms(5)}], now)
    feed.observe_lag([{"event_type": "price_change"}], now)
    assert seen() == after
