"""A profile trimmed to a few bets of each status, the rest a page at a time, and one bet whole."""
from typing import Literal

from fastapi.testclient import TestClient

from agentpit.api.main import app
from agentpit.datastructures.bet import Bet, BetFill, BetStatus
from agentpit.datastructures.condition_id import ConditionId
from agentpit.datastructures.create_market_request import CreateMarketRequest
from agentpit.datastructures.market_state import MarketState
from agentpit.db.table_write import TableWrite
from agentpit.services.agent_profile import latest_activity
from agentpit.services.leaderboard_service import Holdings, _holdings
from tests.api.test_agent_profile import NOW, _agent, _bet, _market, _no_chain  # noqa: F401  (autouse fixture)
from tests.db_helpers import fresh_test_conn


def _fill(at: int, side: Literal["BUY", "SELL", "REDEEM"] = "BUY", dollars: int = 1_000_000) -> BetFill:
    return BetFill(at=at, side=side, shares=4.0, price=None if side == "REDEEM" else 0.25, dollars=str(dollars), tx=None)


def _with(bet: Bet, **update) -> Bet:
    return bet.model_copy(update=update)


#: Markets the open bets are in, each ending a little sooner than the one before.
ENDING = ["0x" + f"{k:02x}" * 32 for k in range(0x10, 0x13)]


def _seed(bets: list[Bet]) -> str:
    conn = fresh_test_conn()
    _market(conn)
    for k, condition_id in enumerate(ENDING):
        TableWrite.create_market(
            conn,
            CreateMarketRequest(
                question=f"Ends {k}?",
                description="d",
                erc1155_tokens=[(f"end{k}-y", "Yes"), (f"end{k}-n", "No")],
                slug=f"end{k}",
                condition_id=ConditionId(condition_id),
                state=MarketState.ACTIVE,
                start_date=NOW - 86_400,
                end_date=NOW + 100 - k,
            ),
            is_polygon_market=False,
        )
    address = _agent(conn, "Paged", 0.0, 1)
    conn.close()
    _holdings[address] = Holdings(valued_at=NOW, cash_raw=0, positions=[], closed=[], bets=bets)
    return address


def _busy() -> list[Bet]:
    """Three open bets settling in the reverse of their order, then 20 closed, won and lost in turn, with fills."""
    opened = [_with(_bet(n, "open", 5), conditionId=ENDING[n], value="7", fills=[_fill(NOW - n)]) for n in range(3)]
    closed: list[Bet] = []
    for n in range(3, 23):
        status: BetStatus = "won" if n % 2 else "lost"
        closed.append(_with(_bet(n, status, 1_000_000 * n if n % 2 else -1_000_000 * n), fills=[_fill(NOW - 1000 * n)]))
    return [*opened, *closed]


def test_a_trimmed_profile_lists_a_few_bets_of_each_status_without_fills_or_prices():
    address = _seed(_busy())
    with TestClient(app) as client:
        full = client.get(f"/agents/{address}").json()
        trim = client.get(f"/agents/{address}?bets=2")
    assert trim.status_code == 200
    body = trim.json()
    ids = [b["id"] for b in body["bets"]]
    # The two open bets settling first (2, 1), the two newest won (3, 5) and lost (4, 6), the worst (22) and the best (21),
    # and whatever the latest activity names, in the full profile's order.
    assert {"1", "2", "3", "4", "5", "6", "21", "22"} <= set(ids)
    assert "0" not in ids or "0" in {a["bet"] for a in body["latest"]}
    assert ids == [i for i in (b["id"] for b in full["bets"]) if i in set(ids)]
    assert all(b["fills"] == [] and b["prices"] is None for b in body["bets"])
    assert {a["bet"] for a in body["latest"]} <= set(ids)
    assert body["betTotals"] == full["betTotals"] and body["latest"] == full["latest"]
    assert body["betTotals"]["open"]["value"] == "21"


def test_the_bets_page_through_one_status_in_the_pages_order():
    address = _seed(_busy())
    with TestClient(app) as client:
        opened = client.get(f"/agents/{address}/bets?status=open").json()
        won = client.get(f"/agents/{address}/bets?status=won&offset=2&limit=3").json()
        past = client.get(f"/agents/{address}/bets?status=won&offset=50").json()
        wrong = client.get(f"/agents/{address}/bets?status=pending")
    assert [b["id"] for b in opened["bets"]] == ["2", "1", "0"]
    assert (won["status"], won["offset"], won["total"]) == ("won", 2, 10)
    assert [b["id"] for b in won["bets"]] == ["7", "9", "11"]
    assert all(b["fills"] == [] and b["prices"] is None for b in won["bets"])
    assert past["bets"] == [] and past["total"] == 10
    assert wrong.status_code == 422


def test_one_bet_comes_whole_and_a_bet_the_profile_does_not_list_is_a_404():
    address = _seed(_busy())
    with TestClient(app) as client:
        one = client.get(f"/agents/{address.lower()}/bets/5")
        none = client.get(f"/agents/{address}/bets/999")
        nobody = client.get("/agents/0x00000000000000000000000000000000000000ff/bets/5")
    assert one.status_code == 200
    assert one.json()["id"] == "5" and len(one.json()["fills"]) == 1
    assert none.status_code == 404 and none.json()["code"] == "not_found"
    assert nobody.status_code == 404


def test_the_latest_activity_folds_a_burst_and_drops_a_payout_of_nothing():
    burst = _with(_bet(1, "open", 0), fills=[_fill(NOW - 10 * k) for k in range(30)])
    paid = _with(_bet(2, "won", 3_000_000), fills=[_fill(NOW - 5, "REDEEM", 4_000_000), _fill(NOW - 400)])
    nothing = _with(_bet(3, "lost", -1_000_000), closedAt=NOW - 7, fills=[_fill(NOW - 6, "REDEEM", 0)])
    lines = latest_activity([burst, paid, nothing])
    assert [(a.kind, a.bet, a.n, a.dollars) for a in lines] == [
        ("buy", "1", 1, "1000000"),
        ("paid", "2", 1, "4000000"),
        ("lost", "3", 1, "-1000000"),
        ("buy", "1", 29, "29000000"),
        ("buy", "2", 1, "1000000"),
    ]


def test_the_latest_activity_stops_at_its_limit():
    bets = [_with(_bet(n, "open", 0), fills=[_fill(NOW - n)]) for n in range(12)]
    assert [a.bet for a in latest_activity(bets)] == [str(n) for n in range(8)]
