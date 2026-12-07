"""P0-6 and the feed kill switch on the order path.

* A fill whose receipt is not in within `order_settle_wait_seconds` answers
  `settlement: "pending"` instead of holding the request, and the settlement
  check finishes it later.
* Orders past the account's in-flight cap get 429; a replay of an order that
  already went through does not count against it.
* A stale Polymarket feed refuses new orders and stops the sweeper; cancels
  and replays still work.
* A client_order_id replays its order; only when both the claim and the
  retry carry a request hash (the MCP trade tool) must they agree.
"""
import threading
import time
from decimal import Decimal
from types import SimpleNamespace

import pytest

from agentpit.config import Settings
from agentpit.datastructures.place_order_request import PlaceOrderRequest
from agentpit.db.table_read import TableRead
from agentpit.domain.exceptions import (
    IdempotencyKeyReusedError,
    InsufficientBalanceError,
    RateLimitedError,
    SettlementPendingError,
    TradingPausedError,
)
from agentpit.liquidity import feed
from agentpit.onchain.deployment import Deployment
from agentpit.ops import ratelimit
from agentpit.services import order_service
from agentpit.services.order_service import OrderService
from tests.db_helpers import fresh_test_db
from tests.fake_skaled import FakeFn, FakeSkaled, make_sender
from tests.onchain._helpers import create_market, fresh_client, hdr, register
from tests.services.test_house_fills import _ask, _place, _world

_ADDR = "0x00000000000000000000000000000000000000a1"


def _service(
    db, chain: FakeSkaled, *, mine: bool = True, usd: int = 10**15, ctf: int = 10**15, **settings
) -> OrderService:
    sender, _, _ = make_sender(chain, mine_on_sleep=mine)
    deployment = Deployment(
        chain_id=1, rpc_url="", admin=_ADDR, usd=_ADDR, faucet=_ADDR, ctf=_ADDR,
        proxy_factory=_ADDR, safe_factory=_ADDR, exchange=_ADDR, signup_grant_raw=0,
    )
    onchain = SimpleNamespace(
        _client=SimpleNamespace(admin_sender=sender, web3=None, deployment=deployment),
        _contracts=SimpleNamespace(
            exchange=SimpleNamespace(functions=SimpleNamespace(matchOrders=lambda *_: FakeFn()))
        ),
        usd_balance=lambda _address: usd,
        ctf_balance=lambda _address, _token: ctf,
        check_sponsored=lambda: None,
    )
    return OrderService(db, onchain, Settings(**settings))  # type: ignore[arg-type]


def _trade_status(db, order_id: str) -> str:
    with db.read() as conn:
        return conn.execute(
            "SELECT STATUS FROM trades WHERE TAKER_ORDER_ID = %s", (order_id,)
        ).fetchone()["STATUS"]


def test_a_confirmed_fill_says_so(house_book):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "20"),))
    placed = _place(_service(db, FakeSkaled()), agent, "101", "BUY", "0.65", "10")
    assert placed.success and placed.settlement == "confirmed"


def test_a_slow_receipt_answers_pending_and_the_settlement_check_finishes_it(
    house_book, monkeypatch
):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "20"),))
    chain = FakeSkaled()
    svc = _service(db, chain, mine=False, order_settle_wait_seconds=2)

    placed = _place(svc, agent, "101", "BUY", "0.65", "10")

    # The fill stands, its transaction is out, nothing is mined yet.
    assert placed.success and placed.status == "matched"
    assert placed.settlement == "pending"
    assert len(placed.transactionsHashes) == 1
    assert _trade_status(db, placed.orderID) == "PENDING"

    chain.mine()
    monkeypatch.setattr(order_service, "Web3ChainRpc", lambda _web3: chain)
    svc.settle_pending(int(time.time()) + 60)
    assert _trade_status(db, placed.orderID) == "CONFIRMED"


def test_a_replay_reports_the_settlement_as_it_now_stands(house_book):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "20"),))
    chain = FakeSkaled()
    svc = _service(db, chain, mine=False, order_settle_wait_seconds=1)
    request = PlaceOrderRequest(
        token_id="101", side="BUY", price=Decimal("0.65"), size=Decimal("10"),
        order_type="FAK", client_order_id="coid-1",
    )
    first = svc.place_order(agent, request)
    assert first.settlement == "pending"
    with db.write() as conn:
        conn.execute("UPDATE trades SET STATUS = 'CONFIRMED'")
    again = svc.place_order(agent, request)
    assert again.orderID == first.orderID and again.settlement == "confirmed"


def test_an_order_with_no_fill_has_no_settlement(house_book):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.9", "20"),))
    placed = _place(_service(db, FakeSkaled()), agent, "101", "BUY", "0.5", "10", kind="GTC")
    assert placed.status == "live" and placed.settlement is None


def test_the_inflight_cap_applies_to_place_order_and_spares_replays(house_book, monkeypatch):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "20"),))
    svc = _service(db, FakeSkaled(), max_inflight_orders_per_user=1)
    request = PlaceOrderRequest(
        token_id="101", side="BUY", price=Decimal("0.65"), size=Decimal("1"),
        order_type="FAK", client_order_id="done-before",
    )
    done = svc.place_order(agent, request)

    inside, release = threading.Event(), threading.Event()
    real = svc._place

    def slow_place(*args):
        inside.set()
        release.wait(5)
        return real(*args)

    monkeypatch.setattr(svc, "_place", slow_place)
    worker = threading.Thread(target=lambda: _place(svc, agent, "101", "BUY", "0.65", "1"))
    worker.start()
    try:
        assert inside.wait(5)
        with pytest.raises(RateLimitedError) as refused:
            _place(svc, agent, "101", "BUY", "0.65", "1")
        assert refused.value.code == "too_many_inflight_orders"
        # a retry of an order that already went through is answered
        assert svc.place_order(agent, request).orderID == done.orderID
    finally:
        release.set()
        worker.join(5)
    assert ratelimit.inflight(agent.user_id) == 0


def test_a_stale_feed_pauses_new_orders_but_not_replays_or_cancels(house_book, monkeypatch):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "20"),))
    svc = _service(db, FakeSkaled(), liquidity_engine_enabled=True, feed_stale_seconds=60)
    monkeypatch.setattr(feed, "_last_event", time.monotonic())
    request = PlaceOrderRequest(
        token_id="101", side="BUY", price=Decimal("0.5"), size=Decimal("1"),
        order_type="GTC", client_order_id="resting",
    )
    resting = svc.place_order(agent, request)
    assert resting.status == "live"

    monkeypatch.setattr(feed, "_last_event", time.monotonic() - 61)
    with pytest.raises(TradingPausedError):
        _place(svc, agent, "101", "BUY", "0.65", "1")
    assert svc.place_order(agent, request).orderID == resting.orderID
    cancelled = svc.cancel_orders(agent, [resting.orderID])
    assert cancelled.canceled == [resting.orderID]


def _coid(size: str, coid: str = "same", price: str = "0.65") -> PlaceOrderRequest:
    return PlaceOrderRequest(
        token_id="101", side="BUY", price=Decimal(price), size=Decimal(size),
        order_type="FAK", client_order_id=coid,
    )


def _order_count(db) -> int:
    with db.read() as conn:
        return conn.execute("SELECT COUNT(*) AS n FROM orders WHERE ORDER_TYPE = 'FAK'").fetchone()["n"]


def test_a_rest_retry_with_other_params_still_replays_its_order(house_book):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "20"),))
    svc = _service(db, FakeSkaled())

    first = svc.place_order(agent, _coid("1"))
    again = svc.place_order(agent, _coid("2", price="0.7"))

    assert again.orderID == first.orderID and again.success
    assert _order_count(db) == 1


def test_a_rest_retry_over_http_with_other_params_replays_and_never_answers_409():
    client = fresh_client()
    key = register(client)["access_token"]
    yes = create_market(client)["erc1155_tokens"][0][0]
    body = {"token_id": yes, "side": "BUY", "price": "0.40", "size": 10, "client_order_id": "rest-retry"}

    first = client.post("/order", headers=hdr(key), json=body)
    again = client.post("/order", headers=hdr(key), json={**body, "price": "0.35", "size": 12})

    assert (first.status_code, again.status_code) == (200, 200)
    assert again.json()["orderID"] == first.json()["orderID"]
    assert "idempotency_key_reused" not in again.text
    orders = client.get("/data/orders", headers=hdr(key)).json()
    assert len([o for o in orders if o["asset_id"] == yes]) == 1


def test_a_request_hash_must_match_the_one_its_claim_stored(house_book):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "20"),))
    svc = _service(db, FakeSkaled())

    first = svc.place_order(agent, _coid("1"), "h1")
    assert svc.place_order(agent, _coid("1"), "h1").orderID == first.orderID
    with pytest.raises(IdempotencyKeyReusedError, match="'same' was already used"):
        svc.place_order(agent, _coid("2"), "h2")
    # A caller without a hash (REST) replays whatever the id placed.
    assert svc.place_order(agent, _coid("2")).orderID == first.orderID
    assert _order_count(db) == 1


def test_a_claim_without_a_hash_replays_for_a_caller_with_one(house_book):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "20"),))
    svc = _service(db, FakeSkaled())

    rest = svc.place_order(agent, _coid("1", coid="from-rest"))

    assert svc.place_order(agent, _coid("2", coid="from-rest"), "h-mcp").orderID == rest.orderID
    with db.read() as conn:
        assert TableRead.get_idempotency_claim(conn, agent.api_key, "from-rest") == (rest.orderID, None)


def test_a_duplicate_that_loses_the_claim_race_is_held_to_the_winners_hash(house_book, monkeypatch):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "20"),))
    svc = _service(db, FakeSkaled())
    first = svc.place_order(agent, _coid("1"), "h1")
    real = svc.replay
    seen: list[str] = []

    def misses_once(user, coid, request_hash=None):
        # The first lookup runs before the winner committed; the read-back
        # after the claim's UniqueViolation sees it.
        seen.append(coid)
        return None if len(seen) == 1 else real(user, coid, request_hash)

    monkeypatch.setattr(svc, "replay", misses_once)
    assert svc.place_order(agent, _coid("1"), "h1").orderID == first.orderID
    seen.clear()
    with pytest.raises(IdempotencyKeyReusedError):
        svc.place_order(agent, _coid("2"), "h2")
    seen.clear()
    # REST's race read-back replays whatever the id placed, as before.
    assert svc.place_order(agent, _coid("3")).orderID == first.orderID

    assert _order_count(db) == 1


def test_the_kill_switch_is_inert_with_the_mirror_off(house_book, monkeypatch):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "20"),))
    monkeypatch.setattr(feed, "_last_event", None)
    svc = _service(db, FakeSkaled(), liquidity_engine_enabled=False, feed_stale_seconds=1)
    assert _place(svc, agent, "101", "BUY", "0.65", "1").success


def test_a_stale_feed_stops_the_sweeper(house_book, monkeypatch):
    db = fresh_test_db()
    _, agent = _world(db)
    book = house_book("101", asks=(("0.9", "20"),))
    svc = _service(db, FakeSkaled(), liquidity_engine_enabled=True, feed_stale_seconds=60)
    monkeypatch.setattr(feed, "_last_event", time.monotonic())
    resting = _place(svc, agent, "101", "BUY", "0.6", "4", kind="GTC")
    _ask(book, "0.5", "20")

    monkeypatch.setattr(feed, "_last_event", time.monotonic() - 61)
    svc.sweep()
    with db.read() as conn:
        assert conn.execute("SELECT COUNT(*) AS n FROM trades").fetchone()["n"] == 0

    monkeypatch.setattr(feed, "_last_event", time.monotonic())
    svc.sweep()
    with db.read() as conn:
        status = conn.execute(
            "SELECT STATUS FROM orders WHERE ORDER_ID = %s", (resting.orderID,)
        ).fetchone()["STATUS"]
    assert status == "matched"


# --- the balance an order may spend while a fill is still settling ----------


def test_a_second_buy_cannot_spend_cash_a_pending_buy_already_took(house_book):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "100"),))
    # $7 on chain: enough for one $6.50-limit buy of 10, not two
    svc = _service(db, FakeSkaled(), mine=False, usd=7_000_000, order_settle_wait_seconds=1)
    first = _place(svc, agent, "101", "BUY", "0.65", "10")
    assert first.settlement == "pending"
    with pytest.raises(SettlementPendingError):
        _place(svc, agent, "101", "BUY", "0.65", "10")
    # a buy the leftover covers goes through
    assert _place(svc, agent, "101", "BUY", "0.05", "1", kind="GTC").success


def test_a_sell_of_shares_still_settling_is_retryable_not_insufficient(house_book):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", bids=(("0.5", "100"),), asks=(("0.6", "100"),))
    svc = _service(db, FakeSkaled(), mine=False, ctf=0, order_settle_wait_seconds=1)
    bought = _place(svc, agent, "101", "BUY", "0.65", "10")
    assert bought.settlement == "pending"
    with pytest.raises(SettlementPendingError):
        _place(svc, agent, "101", "SELL", "0.5", "5")


def test_pending_sells_hold_back_the_shares_they_deliver(house_book):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", bids=(("0.5", "100"),))
    # 10 shares on chain; a pending sell of 8 leaves 2
    svc = _service(db, FakeSkaled(), mine=False, ctf=10_000_000, order_settle_wait_seconds=1)
    sold = _place(svc, agent, "101", "SELL", "0.5", "8")
    assert sold.settlement == "pending"
    assert _place(svc, agent, "101", "SELL", "0.9", "2", kind="GTC").success
    with pytest.raises(SettlementPendingError):
        _place(svc, agent, "101", "SELL", "0.9", "3", kind="GTC")


def test_a_real_shortfall_is_still_insufficient(house_book):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "100"),))
    svc = _service(db, FakeSkaled(), usd=1_000_000)
    with pytest.raises(InsufficientBalanceError):
        _place(svc, agent, "101", "BUY", "0.65", "10")
    svc = _service(db, FakeSkaled(), ctf=0)
    with pytest.raises(InsufficientBalanceError):
        _place(svc, agent, "101", "SELL", "0.5", "1")


def test_settled_fills_no_longer_hold_anything_back(house_book):
    db = fresh_test_db()
    _, agent = _world(db)
    house_book("101", asks=(("0.6", "100"),))
    svc = _service(db, FakeSkaled(), mine=False, usd=7_000_000, order_settle_wait_seconds=1)
    _place(svc, agent, "101", "BUY", "0.65", "10")
    with db.write() as conn:
        conn.execute("UPDATE trades SET STATUS = 'CONFIRMED'")
    # the chain balance is the truth again (the fake still says $7)
    assert _place(svc, agent, "101", "BUY", "0.65", "10").success
