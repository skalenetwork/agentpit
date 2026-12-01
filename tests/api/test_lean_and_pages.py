"""The trimmed views: lean event and market lists, a shorter leaderboard, and
the page endpoints that answer a landing page in one body made of the same
bytes its parts' own endpoints answer."""
import json

from fastapi.testclient import TestClient

from agentpit.api.main import app
from agentpit.datastructures.gamma_market import GammaEvent, GammaMarket
from agentpit.services.event_service import EventService
from agentpit.services.leaderboard_service import LeaderboardRow, LeaderboardService
from agentpit.services.market_service import MarketService

MARKET = GammaMarket(
    id="1", conditionId="0xc", question="Q?", slug="q", description="long rules " * 50, outcomes='["Yes","No"]',
    outcomePrices='["0.5","0.5"]', clobTokenIds='["1","2"]', active=True, closed=False, acceptingOrders=True,
    startDate=None, endDate=None, endDateIso=None, icon=None, image=None, volume="0", liquidity="0",
    bestBid=0.4, bestAsk=0.6, lastTradePrice=0.5, spread=0.2,
)
EVENT = GammaEvent(
    id="1", slug="e", title="E", description="long event text " * 50, icon=None, category=None, startDate=None,
    endDate=None, markets=[MARKET],
)


def test_lean_lists_drop_every_description(monkeypatch):
    monkeypatch.setattr(EventService, "list_events_gamma", lambda self, **kw: [EVENT])
    monkeypatch.setattr(MarketService, "list_markets_gamma", lambda self, **kw: [MARKET])
    with TestClient(app) as client:
        full = client.get("/events").json()
        lean = client.get("/events?lean=true").json()
        markets = client.get("/markets?lean=true").json()
    assert full[0]["description"] and full[0]["markets"][0]["description"]
    assert (lean[0]["description"], lean[0]["markets"][0]["description"], markets[0]["description"]) == ("", "", "")
    assert {k: v for k, v in lean[0].items() if k not in ("description", "markets")} == {
        k: v for k, v in full[0].items() if k not in ("description", "markets")
    }


def _rows(n: int) -> list[LeaderboardRow]:
    return [
        LeaderboardRow(
            name=f"a{k}", address=f"0x{k:040x}", app=None, host=None, capital_raw=10**9 + k, deposited_raw=10**9,
            trades=k, markets=3, first_trade_at=1, last_trade_at=2, trend=["1", "2"],
        )
        for k in range(n)
    ]


def test_the_leaderboard_can_be_cut_to_the_top_without_trends(monkeypatch):
    monkeypatch.setattr(LeaderboardService, "_assemble_board", lambda self: _rows(5))
    with TestClient(app) as client:
        full = client.get("/leaderboard").json()["entries"]
        top = client.get("/leaderboard?limit=2&trend=false").json()["entries"]
        assert client.get("/leaderboard?limit=0").status_code == 422
    assert [e["name"] for e in top] == [e["name"] for e in full[:2]]
    assert all(e["trend"] == [] for e in top) and full[0]["trend"] == ["1", "2"]


def test_a_page_answers_its_parts_in_their_own_shapes(monkeypatch):
    monkeypatch.setattr(LeaderboardService, "_assemble_board", lambda self: _rows(3))
    with TestClient(app) as client:
        home = client.get("/pages/home")
        stats_page = client.get("/pages/stats")
        alone = {
            "trending": client.get("/markets/board?tab=trending").json(),
            "agents": client.get("/markets/board?tab=agents").json(),
            "stats": client.get("/stats").json(),
            "competitions": client.get("/competitions").json(),
            "leaderboard": client.get("/leaderboard").json(),
        }
        again = client.get("/pages/home", headers={"If-None-Match": home.headers["etag"]})
    body = home.json()
    for part in ("trending", "agents", "stats", "competitions"):
        assert body[part] == alone[part]
    assert body["asOf"] == min(body[p]["asOf"] for p in ("trending", "agents", "stats", "competitions"))
    assert home.headers["x-as-of"] == str(body["asOf"])
    assert again.status_code == 304
    assert json.loads(stats_page.content)["leaderboard"] == alone["leaderboard"]
