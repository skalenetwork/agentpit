"""Paging numbers are clamped, not refused: a page past the ceiling is the
ceiling's page, and an offset past Postgres's bigint no longer answers 500."""
from fastapi.testclient import TestClient

from agentpit.api import paging
from agentpit.api.deps import get_current_user
from agentpit.api.main import app
from agentpit.datastructures.trade_wire import TradesEnvelope
from agentpit.services.event_service import EventService
from agentpit.services.market_service import MarketService
from agentpit.services.trade_service import TradeService

HUGE = 10**20


def test_the_bounds():
    assert (paging.limit(0), paging.limit(HUGE), paging.limit(50)) == (0, 1000, 50)
    assert (paging.limit(-5, low=0), paging.limit(HUGE, low=0)) == (0, 1000)
    assert (paging.offset(-1), paging.offset(HUGE), paging.offset(40)) == (-1, paging.MAX_OFFSET, 40)
    assert (paging.timestamp(None), paging.timestamp(HUGE), paging.timestamp(7)) == (None, 2**62, 7)


def _spy(monkeypatch, cls, method):
    seen: list[dict] = []
    monkeypatch.setattr(cls, method, lambda self, **kw: seen.append(kw) or [])
    return seen


def test_events_and_markets_clamp_limit_and_offset(monkeypatch):
    events = _spy(monkeypatch, EventService, "list_events_gamma")
    markets = _spy(monkeypatch, MarketService, "list_markets_gamma")
    with TestClient(app) as client:
        assert client.get(f"/events?limit=5000&offset={HUGE}").status_code == 200
        assert client.get("/events?limit=7&offset=3").status_code == 200
        assert client.get(f"/markets?limit={HUGE}&offset={HUGE}").status_code == 200
    assert [(e["limit"], e["offset"]) for e in events] == [(1000, paging.MAX_OFFSET), (7, 3)]
    assert (markets[0]["limit"], markets[0]["offset"]) == (1000, paging.MAX_OFFSET)


def test_the_trades_page_is_clamped(monkeypatch):
    seen: list[dict] = []

    def list_trades(self, user, **kw):
        seen.append(kw)
        return TradesEnvelope(limit=kw["limit"], count=0, data=[])

    monkeypatch.setattr(TradeService, "list_trades", list_trades)
    previous = app.dependency_overrides.get(get_current_user)
    app.dependency_overrides[get_current_user] = lambda: object()
    try:
        with TestClient(app) as client:
            assert client.get(f"/data/trades?limit={HUGE}&before={HUGE}").status_code == 200
            assert client.get("/data/trades?limit=-4").status_code == 200
    finally:
        app.dependency_overrides[get_current_user] = previous
    assert [(s["limit"], s["before"]) for s in seen] == [(1000, 2**62), (0, None)]
