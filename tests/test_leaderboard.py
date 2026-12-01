from datetime import date
from types import SimpleNamespace

import psycopg
import pytest

from agentpit.config import Settings
from agentpit.datastructures.bet import Bet, BetFill, PriceLine
from agentpit.datastructures.position_wire import PositionWire
from agentpit.db.table_read import DailyClose, TableRead, TradeTally
from agentpit.db.table_write import TableWrite
from agentpit.domain.runner import Runner, runner_for
from agentpit.liquidity import feed
from agentpit.services import leaderboard_service
from agentpit.services.account_service import Wallet
from agentpit.services.leaderboard_service import Holdings, LeaderboardService, daily_trend, drain
from tests.db_helpers import fresh_test_conn, fresh_test_db


def test_only_accounts_that_traded_are_listed():
    """An account with no trade has nothing to rank, and listing every
    registered address would put people on a public board by default."""
    conn = fresh_test_conn()
    traded_id, traded_acct, traded_key = TableWrite.create_user(
        conn, email="traded@example.com", password_hash="x", handle="trader"
    )
    idle_id, _idle_acct, _idle_key = TableWrite.create_user(
        conn, email="idle@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        ("t1", traded_key, 1_700_000_000, "PENDING"),
    )

    rows = TableRead.list_traded_accounts(conn)
    ids = {r.user_id for r in rows}
    assert traded_id in ids
    assert idle_id not in ids
    assert traded_acct is not None
    conn.close()


def test_the_house_is_not_a_competitor():
    """It is the counterparty to nearly every trade on the platform. Ranking
    the market maker against the people trading against it is meaningless."""
    conn = fresh_test_conn()
    house_id, _acct, house_key = TableWrite.create_user(
        conn, email="house@example.com", password_hash="x", handle=None
    )
    TableWrite.mark_user_as_bot(conn, house_key)
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        ("t2", house_key, 1_700_000_000, "PENDING"),
    )

    assert house_id not in {r.user_id for r in TableRead.list_traded_accounts(conn)}
    conn.close()


def test_maker_only_trade_still_counts_as_traded():
    """The membership OR must check both api-key columns. All the other
    fixtures here only ever populate TAKER_API_KEY, so on its own a query
    that quietly narrowed to taker-only would still pass the whole suite."""
    conn = fresh_test_conn()
    maker_id, _maker_acct, maker_key = TableWrite.create_user(
        conn, email="maker@example.com", password_hash="x", handle=None
    )
    _taker_id, _taker_acct, taker_key = TableWrite.create_user(
        conn, email="taker@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s, %s)",
        ("t4", taker_key, maker_key, 1_700_000_000, "PENDING"),
    )

    ids = {r.user_id for r in TableRead.list_traded_accounts(conn)}
    assert maker_id in ids
    conn.close()


def test_a_wallet_that_moved_apusd_to_another_is_off_the_board():
    """A gift ranks as earned, so both ends leave the board. The first block
    flagged stays, and a later scan reports nobody new."""
    conn = fresh_test_conn()
    user_id, acct, key = TableWrite.create_user(
        conn, email="gifted@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        ("t6", key, 1_700_000_000, "PENDING"),
    )
    stranger = "0x" + "ab" * 20

    assert TableWrite.flag_peer_transfers(conn, {acct.address.lower(): 7, stranger: 7}) == [acct.address]
    assert TableWrite.flag_peer_transfers(conn, {acct.address.lower(): 9}) == []
    assert user_id not in {r.user_id for r in TableRead.list_traded_accounts(conn)}
    block = conn.execute("SELECT PEER_TRANSFER_BLOCK FROM users WHERE USER_ID = %s", (user_id,)).fetchone()
    assert block["PEER_TRANSFER_BLOCK"] == 7
    conn.close()


def test_snapshots_round_trip():
    conn = fresh_test_conn()
    user_id, _acct, _key = TableWrite.create_user(
        conn, email="snap@example.com", password_hash="x", handle=None
    )
    TableWrite.insert_account_snapshot(conn, user_id, 1_000, 111, 222)
    TableWrite.insert_account_snapshot(conn, user_id, 2_000, 333, 444)

    latest = TableRead.latest_account_snapshots(conn)
    assert latest[user_id] == (333, 444, 0, 0), "the most recent row wins"
    conn.close()


def test_latest_snapshot_breaks_a_tied_t_by_insertion_order():
    """A retried or duplicated pass can stamp two rows for the same account
    with the same T; SNAPSHOT_ID DESC keeps the winner deterministic -- the
    most recently written row -- instead of leaving it up to plan shape."""
    conn = fresh_test_conn()
    user_id, _acct, _key = TableWrite.create_user(
        conn, email="tie@example.com", password_hash="x", handle=None
    )
    TableWrite.insert_account_snapshot(conn, user_id, 5_000, 111, 222)
    TableWrite.insert_account_snapshot(conn, user_id, 5_000, 999, 888)

    latest = TableRead.latest_account_snapshots(conn)
    assert latest[user_id] == (999, 888, 0, 0)
    conn.close()


def test_daily_closes_keep_the_last_snapshot_of_each_utc_day():
    conn = fresh_test_conn()
    user_id, _a, _k = TableWrite.create_user(conn, email="closes@example.com", password_hash="x", handle=None)
    other_id, _b, _o = TableWrite.create_user(conn, email="other@example.com", password_hash="x", handle=None)
    x = 20_454 * 86_400
    for t, capital in ((x, 1), (x + 86_399, 2), (x + 86_405, 3), (x + 86_405, 4), (x + 3 * 86_400, 5)):
        TableWrite.insert_account_snapshot(conn, user_id, t, capital, 0)
    TableWrite.insert_account_snapshot(conn, other_id, x + 86_405, 9, 0)
    closes = TableRead.daily_closes(conn, [user_id], date(2026, 1, 2))
    conn.close()
    assert closes == {user_id: [
        DailyClose(day=date(2026, 1, 2), capital=4, deposited=0),
        DailyClose(day=date(2026, 1, 4), capital=5, deposited=0),
    ]}


def test_daily_closes_read_each_account_once_and_skip_the_ones_without_rows():
    conn = fresh_test_conn()
    user_id, _a, _k = TableWrite.create_user(conn, email="dup@example.com", password_hash="x", handle=None)
    empty_id, _b, _e = TableWrite.create_user(conn, email="none@example.com", password_hash="x", handle=None)
    late_id, _c, _l = TableWrite.create_user(conn, email="late@example.com", password_hash="x", handle=None)
    x = 20_454 * 86_400
    TableWrite.insert_account_snapshot(conn, user_id, x + 10, 7, 0)
    TableWrite.insert_account_snapshot(conn, late_id, x - 86_400, 8, 0)  # only before `since`
    closes = TableRead.daily_closes(conn, [user_id, user_id, empty_id, late_id], date(2026, 1, 1))
    conn.close()
    assert closes == {user_id: [DailyClose(day=date(2026, 1, 1), capital=7, deposited=0)]}


def test_the_latest_snapshot_of_each_account_and_none_for_one_without():
    conn = fresh_test_conn()
    user_id, _a, _k = TableWrite.create_user(conn, email="a@example.com", password_hash="x", handle=None)
    TableWrite.create_user(conn, email="b@example.com", password_hash="x", handle=None)
    TableWrite.insert_account_snapshot(conn, user_id, 3, 1, 1)
    TableWrite.insert_account_snapshot(conn, user_id, 1, 2, 2)
    assert TableRead.latest_account_snapshots(conn) == {user_id: (1, 1, 0, 0)}
    conn.close()


def test_thinning_breaks_a_tied_close_by_insertion_order():
    conn = fresh_test_conn()
    user_id, _a, _k = TableWrite.create_user(conn, email="tieclose@example.com", password_hash="x", handle=None)
    TableWrite.insert_account_snapshot(conn, user_id, 5_000, 111, 0)
    TableWrite.insert_account_snapshot(conn, user_id, 5_000, 999, 0)
    assert TableWrite.thin_account_snapshots(conn, 10**9) == 1
    assert TableRead.latest_account_snapshots(conn)[user_id] == (999, 0, 0, 0)
    conn.close()


# ----- LeaderboardService: orchestration and the money arithmetic ----------


class _FakeChain:
    """`deployment_id` mirrors OnchainAdmin's property -- the valuation pass reads
    it once per account to decide whether the chain was replaced."""

    def __init__(self, deployment_id: str = "test-deployment"):
        self.deployment_id = deployment_id


class _FakeAccounts:
    """Cash, open and closed positions and bets keyed by address; an address
    never given any holds nothing, like the real AccountService for an account
    that never traded. `handed` records the previous bets and valuation time
    each valuation passed."""

    def __init__(
        self,
        cash: dict[str, int] | None = None,
        positions: dict[str, list[PositionWire]] | None = None,
        closed: dict[str, list[PositionWire]] | None = None,
        bets: dict[str, list[Bet]] | None = None,
    ):
        self._cash = cash or {}
        self._positions = positions or {}
        self._closed = closed or {}
        self._bets = bets or {}
        self.handed: list[tuple[list[Bet], int]] = []

    def wallet(self, address: str) -> Wallet:
        return Wallet(7, self._cash.get(address, 0), self._positions.get(address, []))

    def list_closed_positions(self, address: str) -> list[PositionWire]:
        return self._closed.get(address, [])

    def list_bets(self, address: str, positions: list[PositionWire], now: int, previous: list[Bet], previous_at: int) -> list[Bet]:
        self.handed.append((previous, previous_at))
        return self._bets.get(address, [])


def _worth(value: float, cost: float = 0.0) -> list[PositionWire]:
    return [PositionWire(currentValue=value, initialValue=cost)]


class _FakeTransfers:
    """`peer_transfers` answering from a list, recording each `from_block`."""

    def __init__(self, *answers: tuple[dict[str, int], int]):
        self._answers = list(answers)
        self.asked: list[int] = []

    def peer_transfers(self, from_block: int) -> tuple[dict[str, int], int]:
        self.asked.append(from_block)
        return self._answers.pop(0)


def test_the_transfer_scan_reads_on_from_where_it_stopped():
    conn = fresh_test_conn()
    user_id, acct, key = TableWrite.create_user(
        conn, email="scanned@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        ("t7", key, 1_700_000_000, "PENDING"),
    )
    conn.close()

    db = fresh_test_db()
    onchain = _FakeTransfers(({acct.address.lower(): 40}, 51), ({}, 60))
    service = LeaderboardService(db, onchain, _FakeAccounts(), Settings())
    service.exclude_peer_transfers()
    service.exclude_peer_transfers()

    assert (onchain.asked, leaderboard_service.peer_next_block()) == ([0, 51], 60)
    with db.read() as check:
        assert user_id not in {r.user_id for r in TableRead.list_traded_accounts(check)}
    db.close()


def test_a_failed_flag_write_leaves_the_transfer_scan_where_it_was(monkeypatch):
    """The blocks it read count as scanned only once their flags are written:
    a competition turns final on the scan's position."""
    conn = fresh_test_conn()
    user_id, acct, key = TableWrite.create_user(
        conn, email="unwritten@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        ("t8", key, 1_700_000_000, "PENDING"),
    )
    conn.close()

    flag, writes = TableWrite.flag_peer_transfers, []

    def lose_the_first_write(conn, found):
        writes.append(found)
        if len(writes) == 1:
            raise psycopg.OperationalError("the connection was lost")
        return flag(conn, found)

    monkeypatch.setattr(TableWrite, "flag_peer_transfers", lose_the_first_write)
    db = fresh_test_db()
    gift = {acct.address.lower(): 40}
    onchain = _FakeTransfers((gift, 51), (gift, 51))
    service = LeaderboardService(db, onchain, _FakeAccounts(), Settings())

    with pytest.raises(psycopg.OperationalError):
        service.exclude_peer_transfers()
    assert leaderboard_service.peer_next_block() == 0

    service.exclude_peer_transfers()

    assert (onchain.asked, leaderboard_service.peer_next_block()) == ([0, 0], 51)
    with db.read() as check:
        assert user_id not in {r.user_id for r in TableRead.list_traded_accounts(check)}
    db.close()


def test_valuing_an_account_keeps_what_it_holds_for_the_profile(monkeypatch):
    closed = [PositionWire(cashPnl=12.5)]
    service = LeaderboardService(
        db=None,
        onchain=_FakeChain(),
        accounts=_FakeAccounts({"0xabc": 30_000_000_000}, {"0xabc": _worth(70_000.0, 50_000.0)}, {"0xabc": closed}),
        settings=Settings(),
    )
    monkeypatch.setattr(leaderboard_service, "time", SimpleNamespace(time=lambda: 1_700_000_000.9))
    held = service.value_account("0xabc")
    assert (held.valued_at, held.cash_raw + held.value_raw, held.cost_raw) == (
        1_700_000_000,
        100_000_000_000,
        50_000_000_000,
    )
    assert held.closed == closed
    assert service.holdings("0xabc") is leaderboard_service._holdings["0xabc"] is held


def test_valuing_an_account_keeps_its_bets_and_hands_them_to_the_next_valuation(monkeypatch):
    bet = Bet(
        id="1", conditionId="0x1", title="Will it?", icon=None, url=None, outcome="Yes", status="open", openedAt=1,
        closedAt=None, buys=1, sells=0, entry=0.5, exit=None, shares=2.0, sold=0.0, held=2.0, cost="1000000",
        back="0", value="0", sellsFor="0", pnl="-1000000", fills=[], prices=None,
    )
    accounts = _FakeAccounts(bets={"0xbet": [bet]})
    service = LeaderboardService(db=None, onchain=_FakeChain(), accounts=accounts, settings=Settings())
    monkeypatch.setattr(leaderboard_service, "time", SimpleNamespace(time=lambda: 1_700_000_000))
    first = service.value_account("0xbet")
    service.value_account("0xbet")
    assert first.bets == [bet]
    assert accounts.handed == [([], 0), ([bet], 1_700_000_000)]


def test_the_board_is_assembled_once_per_ttl(monkeypatch):
    builds = []
    leaderboard_service.BOARD.reset()
    monkeypatch.setattr(LeaderboardService, "_assemble_board", lambda self: builds.append(len(builds)) or [])
    cached = LeaderboardService(db=None, onchain=None, accounts=None, settings=Settings(AGENTPIT_BOARD_TTL_SECONDS=60))
    assert cached.build_board() is cached.build_board()
    fresh = LeaderboardService(db=None, onchain=None, accounts=None, settings=Settings(AGENTPIT_BOARD_TTL_SECONDS=0))
    fresh.build_board()
    assert builds == [0, 1]


def test_holdings_the_pass_has_not_reached_are_valued_once_on_demand():
    service = LeaderboardService(
        db=None,
        onchain=_FakeChain(),
        accounts=_FakeAccounts({"0xabc": 42_000_000}),
        settings=Settings(),
    )
    held = service.holdings("0xabc")
    assert (held.cash_raw, held.value_raw, held.cost_raw, held.positions) == (42_000_000, 0, 0, [])
    assert service.holdings("0xabc") is held


def test_the_daily_trend_starts_at_the_first_close_and_carries_a_missing_day():
    closes = [
        DailyClose(day=date(2026, 1, 2), capital=101, deposited=100),
        DailyClose(day=date(2026, 1, 4), capital=97, deposited=100),
    ]
    assert daily_trend(closes, date(2026, 1, 6)) == (date(2026, 1, 2), ["1", "1", "-3", "-3", "-3"])
    assert daily_trend([], date(2026, 1, 6)) == (None, [])


def test_take_snapshot_writes_one_row_per_traded_account_with_deposited():
    conn = fresh_test_conn()
    user_id, acct, key = TableWrite.create_user(
        conn, email="valued@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        ("t5", key, 1_700_000_000, "PENDING"),
    )
    TableWrite.set_total_deposited(conn, user_id, 55_000_000_000)
    conn.close()

    db = fresh_test_db()
    accounts = _FakeAccounts({acct.address: 30_000_000_000}, {acct.address: _worth(70_000.0)})
    service = LeaderboardService(db, _FakeChain(), accounts, Settings())

    written = service.take_snapshot()
    assert written == 1

    check = fresh_test_conn()
    latest = TableRead.latest_account_snapshots(check)
    check.close()
    # The fake values positions at $70k with no cost recorded, so the whole
    # $70k reads as unrealized -- which is the point: none of it is banked.
    assert latest[user_id] == (
        100_000_000_000,
        55_000_000_000,
        0,
        70_000_000_000,
    )
    db.close()


def test_one_account_write_failure_does_not_cost_the_rest(monkeypatch):
    """The per-account guard must cover the write, not just the on-chain
    read. Patch insert_account_snapshot to blow up for exactly one of two
    traded accounts and confirm the other still gets its row -- and that
    take_snapshot reports 1 rather than raising out of the whole pass."""
    conn = fresh_test_conn()
    bad_id, _bad_acct, bad_key = TableWrite.create_user(
        conn, email="bad@example.com", password_hash="x", handle=None
    )
    good_id, _good_acct, good_key = TableWrite.create_user(
        conn, email="good@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        ("t-bad", bad_key, 1_700_000_000, "PENDING"),
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        ("t-good", good_key, 1_700_000_100, "PENDING"),
    )
    conn.close()

    real_insert = TableWrite.insert_account_snapshot

    def flaky_insert(
        db, user_id, t, capital_raw, deposited_raw, invested_raw=0, unrealized_raw=0
    ):
        if user_id == bad_id:
            raise RuntimeError("db hiccup on insert")
        return real_insert(
            db, user_id, t, capital_raw, deposited_raw, invested_raw, unrealized_raw
        )

    monkeypatch.setattr(TableWrite, "insert_account_snapshot", flaky_insert)

    db = fresh_test_db()
    service = LeaderboardService(db, _FakeChain(), _FakeAccounts(), Settings())

    written = service.take_snapshot()
    assert written == 1

    check = fresh_test_conn()
    latest = TableRead.latest_account_snapshots(check)
    check.close()
    assert good_id in latest
    assert bad_id not in latest
    db.close()


from agentpit.services.leaderboard_service import (
    RANK_FLOOR,
    SORTS,
    LeaderboardRow,
    display_name,
    places,
    rank_rows,
)


def _row(name, capital, deposited, trades=1, markets=1, address="0x" + "11" * 20):
    return LeaderboardRow(
        name=name,
        address=address,
        app=None,
        host=None,
        capital_raw=capital,
        deposited_raw=deposited,
        trades=trades,
        markets=markets,
        first_trade_at=0,
        last_trade_at=0,
    )


def test_earned_and_return_come_off_capital_and_deposits():
    row = _row("a", capital=120_000_000_000, deposited=100_000_000_000)
    assert row.earned_raw == 20_000_000_000
    assert row.return_pct == 20.0


def test_return_is_zero_rather_than_dividing_by_zero():
    """Cannot happen once the signup grant counts as the first deposit, which
    is exactly why it does. Pinned so that stays true."""
    assert _row("a", capital=5, deposited=0).return_pct == 0.0


def test_default_sort_is_return_not_capital():
    """The default sort is what 'the leaderboard' means to a visitor, and
    capital alone ranks whoever pressed the top-up button most."""
    big_pile = _row("whale", capital=900_000_000_000, deposited=900_000_000_000)
    good_trader = _row("sharp", capital=150_000_000_000, deposited=100_000_000_000)
    assert [r.name for r in rank_rows([big_pile, good_trader], "return")] == [
        "sharp",
        "whale",
    ]
    assert [r.name for r in rank_rows([big_pile, good_trader], "capital")] == [
        "whale",
        "sharp",
    ]


def test_the_name_is_the_handle_or_the_truncated_address():
    assert display_name("degen_trader", "0x" + "ab" * 20) == "degen_trader"
    assert display_name(None, "0x1234567890abcdef1234567890abcdef12345678") == (
        "0x1234…5678"
    )


def test_ties_break_deterministically_by_address():
    """`list_traded_accounts` has no guaranteed row order of its own (a plain
    `SELECT DISTINCT`), so two accounts tied on every ranking figure could
    otherwise flip position between two cache refreshes with no change in the
    underlying data. Feeding rank_rows the same two rows in both orders must
    still produce the same output order."""
    a = _row(
        "a", capital=100_000_000_000, deposited=100_000_000_000, trades=3,
        address="0x" + "aa" * 20,
    )
    b = _row(
        "b", capital=100_000_000_000, deposited=100_000_000_000, trades=3,
        address="0x" + "bb" * 20,
    )
    for sort in SORTS:
        first = [r.address for r in rank_rows([a, b], sort)]
        second = [r.address for r in rank_rows([b, a], sort)]
        assert first == second, f"sort={sort} was not deterministic"


def test_places_rank_by_return_only_at_the_market_floor():
    hot = _row("hot", capital=150, deposited=100, trades=40, markets=RANK_FLOOR - 1, address="0x" + "99" * 20)
    first = _row("first", capital=120, deposited=100, trades=RANK_FLOOR, markets=RANK_FLOOR, address="0x" + "33" * 20)
    tied_low = _row("tied_low", capital=110, deposited=100, trades=40, markets=12, address="0x" + "11" * 20)
    tied_high = _row("tied_high", capital=110, deposited=100, trades=RANK_FLOOR, markets=RANK_FLOOR, address="0x" + "22" * 20)
    assert places([tied_low, hot, tied_high, first]) == {first.address: 1, tied_high.address: 2, tied_low.address: 3}


# ----- take_snapshot: the wipe reset moves here -----------------------------


def _seed_traded_user(email: str, *, deployed: str | None, deposited: int):
    """A traded account with a stored deployment identity and a deposit
    ledger. Returns (user_id, account)."""
    conn = fresh_test_conn()
    user_id, acct, key = TableWrite.create_user(
        conn, email=email, password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        (f"t-{email}", key, 1_700_000_000, "PENDING"),
    )
    TableWrite.set_total_deposited(conn, user_id, deposited)
    if deployed is not None:
        TableWrite.set_deployment_id(conn, user_id, deployed)
    conn.close()
    return user_id, acct


def _deposited(user_id: str) -> int | None:
    conn = fresh_test_conn()
    row = conn.execute(
        "SELECT TOTAL_DEPOSITED FROM users WHERE USER_ID = %s", (user_id,)
    ).fetchone()
    conn.close()
    return None if row is None else row["TOTAL_DEPOSITED"]


def test_the_pass_resets_a_wiped_account_the_bots_never_top_up():
    """The whole point of moving the check here. This account authenticates by
    API key: it never logs in and never tops up, so neither of the two earlier
    homes for this reset could ever reach it."""
    user_id, acct = _seed_traded_user(
        "wiped@example.com", deployed="old-deployment", deposited=900_000_000_000
    )
    db = fresh_test_db()
    service = LeaderboardService(db, _FakeChain("new-deployment"), _FakeAccounts(), Settings())

    service.take_snapshot()

    assert _deposited(user_id) == 0
    db.close()


def test_a_second_pass_leaves_the_reset_figure_alone():
    """The test the two previous attempts lacked. A level-triggered check --
    'balance is zero', 'identity does not match' evaluated against a value the
    reset itself does not change -- re-fires every tick and erases whatever the
    account was granted in between. The reset swaps the identity, so the second
    pass matches and changes nothing."""
    user_id, acct = _seed_traded_user(
        "twice@example.com", deployed="old-deployment", deposited=900_000_000_000
    )
    db = fresh_test_db()
    service = LeaderboardService(db, _FakeChain("new-deployment"), _FakeAccounts(), Settings())

    service.take_snapshot()
    conn = fresh_test_conn()
    TableWrite.set_total_deposited(conn, user_id, 100_000_000_000)
    conn.close()
    service.take_snapshot()

    assert _deposited(user_id) == 100_000_000_000
    db.close()


def test_an_unchanged_deployment_accumulates_untouched():
    user_id, acct = _seed_traded_user(
        "same@example.com", deployed="same-deployment", deposited=140_000_000_000
    )
    db = fresh_test_db()
    service = LeaderboardService(db, _FakeChain("same-deployment"), _FakeAccounts(), Settings())

    service.take_snapshot()

    assert _deposited(user_id) == 140_000_000_000
    db.close()


def test_an_absent_identity_is_recorded_without_a_reset():
    """The row predates the column, which is no evidence of a wipe. Recording
    it is what makes the NEXT redeploy detectable."""
    user_id, acct = _seed_traded_user(
        "absent@example.com", deployed=None, deposited=140_000_000_000
    )
    db = fresh_test_db()
    service = LeaderboardService(db, _FakeChain("first-seen"), _FakeAccounts(), Settings())

    service.take_snapshot()

    assert _deposited(user_id) == 140_000_000_000
    conn = fresh_test_conn()
    stored = TableRead.get_deployment_id(conn, user_id)
    conn.close()
    assert stored == "first-seen"
    db.close()


def test_the_snapshot_records_the_reset_figure_not_the_stale_one():
    """Ordering, asserted directly: the reset must land before the deposit is
    read, or the row written this tick still carries the pre-wipe number and
    the board shows -100% until the next pass."""
    user_id, acct = _seed_traded_user(
        "ordering@example.com", deployed="old", deposited=900_000_000_000
    )
    db = fresh_test_db()
    service = LeaderboardService(db, _FakeChain("new"), _FakeAccounts(), Settings())

    service.take_snapshot()

    conn = fresh_test_conn()
    latest = TableRead.latest_account_snapshots(conn)
    conn.close()
    assert latest[user_id] == (0, 0, 0, 0)
    db.close()


class _Clocked(_FakeAccounts):
    """Each wallet read takes 100 s of `clock` and is logged in `read`; the
    first one touches `touched`."""

    def __init__(self, clock: list[int], touched: str = "", **kwargs):
        super().__init__(**kwargs)
        self.clock, self.touched, self.read = clock, touched, []

    def wallet(self, address: str) -> Wallet:
        if not self.read and self.touched:
            leaderboard_service.touch(self.touched)
        self.clock[0] += 100
        self.read.append(address)
        return super().wallet(address)


def _snapshot_times() -> dict[str, list[int]]:
    conn = fresh_test_conn()
    rows = conn.execute("SELECT USER_ID, T FROM account_snapshots ORDER BY T").fetchall()
    conn.close()
    out: dict[str, list[int]] = {}
    for r in rows:
        out.setdefault(r["USER_ID"], []).append(r["T"])
    return out


def test_each_snapshot_is_dated_when_its_wallet_read_returned(monkeypatch):
    clock = [1_700_000_000]
    monkeypatch.setattr(leaderboard_service, "time", SimpleNamespace(time=lambda: clock[0]))
    ids = [_seed_traded_user(f"dated{k}@example.com", deployed=None, deposited=0)[0] for k in range(2)]
    drain()

    LeaderboardService(fresh_test_db(), _FakeChain(), _Clocked(clock), Settings()).take_snapshot()

    assert sorted(t for user_id in ids for t in _snapshot_times()[user_id]) == [1_700_000_100, 1_700_000_200]


def test_a_full_pass_values_an_account_touched_meanwhile_before_the_next_one(monkeypatch):
    clock = [1_700_000_000]
    monkeypatch.setattr(leaderboard_service, "time", SimpleNamespace(time=lambda: clock[0]))
    addresses = [_seed_traded_user(f"pass{k}@example.com", deployed=None, deposited=0)[1].address for k in range(3)]
    drain()
    accounts = _Clocked(clock, touched=addresses[2].lower())

    written = LeaderboardService(fresh_test_db(), _FakeChain(), accounts, Settings()).take_snapshot()

    assert (written, len(accounts.read), accounts.read[1]) == (4, 4, addresses[2])


def test_a_position_without_a_book_holds_the_row_until_the_grace_then_takes_marks(monkeypatch, caplog):
    clock = [1_700_000_000]
    monkeypatch.setattr(leaderboard_service, "time", SimpleNamespace(time=lambda: clock[0]))
    books: set[str] = set()
    monkeypatch.setattr(feed, "booked", lambda token: token in books)
    user_id, acct = _seed_traded_user("bookless@example.com", deployed=None, deposited=0)
    held = [PositionWire(asset="rain", currentValue=5.0), PositionWire(asset="dry", currentValue=1.0, settled=True)]
    service = LeaderboardService(fresh_test_db(), _FakeChain(), _FakeAccounts(positions={acct.address: held}), Settings())
    drain()

    def snapshot(at: int) -> int:
        clock[0] = 1_700_000_000 + at
        return service.take_snapshot()

    waited = [snapshot(0), snapshot(feed.BOOK_GRACE - 1)]
    kept = leaderboard_service._holdings[acct.address].valued_at
    with caplog.at_level("WARNING", logger=leaderboard_service.log.name):
        late = snapshot(feed.BOOK_GRACE)
    books.add("rain")
    booked = snapshot(feed.BOOK_GRACE + 1)
    books.clear()
    again = snapshot(2 * feed.BOOK_GRACE)

    assert (waited, kept, late, booked, again) == ([0, 0], 1_700_000_000 + feed.BOOK_GRACE - 1, 1, 1, 0)
    assert [r.getMessage() for r in caplog.records if "rain" in r.getMessage()] == [
        f"Snapshot of {acct.address} taken at marks: no book for rain for {feed.BOOK_GRACE}s"
    ]
    assert _snapshot_times()[user_id] == [1_700_000_000 + feed.BOOK_GRACE, 1_700_000_000 + feed.BOOK_GRACE + 1]


def test_without_the_engine_or_a_position_every_valuation_is_written(monkeypatch):
    monkeypatch.setattr(feed, "HOUSE", None)
    _user_id, acct = _seed_traded_user("unmirrored@example.com", deployed=None, deposited=0)
    held = {acct.address: [PositionWire(asset="rain", currentValue=5.0)]}
    drain()

    unmirrored = LeaderboardService(fresh_test_db(), _FakeChain(), _FakeAccounts(positions=held), Settings()).take_snapshot()
    monkeypatch.setattr(feed, "booked", lambda token: False)
    cash_only = LeaderboardService(fresh_test_db(), _FakeChain(), _FakeAccounts(), Settings()).take_snapshot()

    assert (unmirrored, cash_only) == (1, 1)


def _held_bet() -> Bet:
    return Bet(
        id="7", conditionId="0x7", title="Will it?", icon=None, url=None, outcome="Yes", status="open", openedAt=1,
        closedAt=None, buys=1, sells=0, entry=0.5, exit=None, shares=2.0, sold=0.0, held=2.0, cost="1000000",
        back="0", value="1200000", sellsFor="1100000", pnl="200000",
        fills=[BetFill(at=1, side="BUY", shares=2.0, price=0.5, dollars="1000000", tx="0xabc")],
        prices=PriceLine(start=1, minutes=[0, 5], permille=[500, 600]),
    )


def test_a_valuation_reads_back_as_saved_with_the_condition_id_its_wire_shape_drops():
    held = Holdings(7, 42_000_000, _worth(5.0, 4.0), [PositionWire(cashPnl=1.5)], [_held_bet()])
    loaded = Holdings.load(held.dump())
    assert (loaded, loaded.bets[0].conditionId) == (held, "0x7")


def test_a_restart_starts_from_the_holdings_the_last_pass_saved(monkeypatch):
    """The board, profiles and races read holdings: started empty, the hero
    showed no agent until the first pass after a deploy reached each one."""
    monkeypatch.setattr(leaderboard_service, "time", SimpleNamespace(time=lambda: 1_700_000_000))
    _user_id, acct = _seed_traded_user("restored@example.com", deployed=None, deposited=0)
    accounts = _FakeAccounts({acct.address: 42_000_000}, {acct.address: _worth(5.0, 4.0)}, bets={acct.address: [_held_bet()]})
    db = fresh_test_db()
    LeaderboardService(db, _FakeChain(), accounts, Settings()).take_snapshot()
    saved = leaderboard_service._holdings.pop(acct.address)

    replaced = LeaderboardService(db, _FakeChain("replaced"), accounts, Settings()).restore_holdings()
    restored = LeaderboardService(db, _FakeChain(), accounts, Settings()).restore_holdings()

    assert (replaced, restored, leaderboard_service._holdings[acct.address]) == (0, 1, saved)
    db.close()


def test_a_restore_keeps_a_valuation_taken_since_the_start_and_skips_one_that_no_longer_reads(caplog):
    fresh = Holdings(9, 1, [], [])
    leaderboard_service._holdings["0xfresh"] = fresh
    conn = fresh_test_conn()
    TableWrite.save_account_holdings(conn, "0xfresh", "test-deployment", 8, Holdings(8, 2, [], []).dump())
    TableWrite.save_account_holdings(conn, "0xold", "test-deployment", 8, '{"valued_at":8}')
    conn.close()
    db = fresh_test_db()

    with caplog.at_level("WARNING", logger=leaderboard_service.log.name):
        restored = LeaderboardService(db, _FakeChain(), None, Settings()).restore_holdings()

    assert (restored, leaderboard_service._holdings) == (0, {"0xfresh": fresh})
    assert "0xold" in caplog.text
    db.close()


def test_thin_snapshots_leaves_the_last_48_hours_dense():
    day = 86_400
    conn = fresh_test_conn()
    user_id, _acct, _key = TableWrite.create_user(
        conn, email="dense@example.com", password_hash="x", handle=None
    )
    kept = [7 * day + 200, 8 * day + 43_201, 9 * day + 100, 9 * day + 200, 10 * day + 43_100]
    for t in (7 * day + 100, 8 * day + 43_199, *kept):
        TableWrite.insert_account_snapshot(conn, user_id, t, t, 0)
    conn.close()

    db = fresh_test_db()
    service = LeaderboardService(db, onchain=None, accounts=None, settings=Settings())
    assert service.thin_snapshots(10 * day + 43_200) == 2
    assert service.thin_snapshots(10 * day + 43_200) == 0

    check = fresh_test_conn()
    rows = check.execute("SELECT T FROM account_snapshots ORDER BY T").fetchall()
    check.close()
    assert [r["T"] for r in rows] == sorted(kept)
    db.close()


def test_a_self_matched_trade_counts_once_not_twice():
    """Both the membership EXISTS-OR and the count LATERAL's UNION ALL emit a
    hit per api-key column, so a trade whose taker and maker are the same
    account can look like two. The count must not change: this is the
    regression a plain COUNT(*) over the union would introduce silently, and
    membership must not list the same user_id twice either."""
    conn = fresh_test_conn()
    user_id, _acct, key = TableWrite.create_user(
        conn, email="selfmatch@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s, %s)",
        ("t-self", key, key, 1_700_000_000, "PENDING"),
    )

    assert TableRead.count_trades_by_user(conn, 1_700_000_050)[user_id].trades == 1
    assert [r.user_id for r in TableRead.list_traded_accounts(conn)] == [user_id]
    conn.close()


def test_counts_cover_both_sides_of_a_trade():
    conn = fresh_test_conn()
    maker_id, _m, maker_key = TableWrite.create_user(
        conn, email="counted-maker@example.com", password_hash="x", handle=None
    )
    taker_id, _t, taker_key = TableWrite.create_user(
        conn, email="counted-taker@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, MARKET, TAKER_API_KEY, MAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s, %s, %s)",
        ("t-both", "m-1", taker_key, maker_key, 1_700_000_000, "PENDING"),
    )
    for trade_id, market in (("t-taker-again", "m-1"), ("t-taker-other", "m-2")):
        conn.execute(
            "INSERT INTO trades (TRADE_ID, MARKET, TAKER_API_KEY, MATCH_TIME, STATUS) "
            "VALUES (%s, %s, %s, %s, %s)",
            (trade_id, market, taker_key, 1_700_000_100, "PENDING"),
        )

    tallies = TableRead.count_trades_by_user(conn, 1_700_000_050)
    assert tallies[taker_id] == TradeTally(
        trades=3, trades_before=1, markets=2, markets_before=1, first_trade_at=1_700_000_000, last_trade_at=1_700_000_100
    )
    assert tallies[maker_id] == TradeTally(
        trades=1, trades_before=1, markets=1, markets_before=1, first_trade_at=1_700_000_000, last_trade_at=1_700_000_000
    )
    conn.close()


def test_a_failed_trade_does_not_put_an_account_on_the_board():
    """Every other trade reader in the codebase excludes STATUS = 'FAILED'
    (account_service.py, order_service.py, liquidity/tape.py's convention
    comment) because it never settled. An account whose only trade failed
    must not appear on the board, and a FAILED trade must not count toward
    an otherwise-traded account's total either."""
    conn = fresh_test_conn()
    only_failed_id, _acct, only_failed_key = TableWrite.create_user(
        conn, email="onlyfailed@example.com", password_hash="x", handle=None
    )
    mixed_id, _m, mixed_key = TableWrite.create_user(
        conn, email="mixedstatus@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        ("t-only-failed", only_failed_key, 1_700_000_000, "FAILED"),
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, MARKET, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s, %s)",
        ("t-mixed-good", "m-1", mixed_key, 1_700_000_000, "PENDING"),
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, MARKET, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s, %s)",
        ("t-mixed-failed", "m-2", mixed_key, 1_700_000_100, "FAILED"),
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, MARKET, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s, %s)",
        ("t-mixed-early-failed", "m-3", mixed_key, 1_699_999_900, "FAILED"),
    )

    ids = {r.user_id for r in TableRead.list_traded_accounts(conn)}
    assert only_failed_id not in ids
    assert mixed_id in ids

    tallies = TableRead.count_trades_by_user(conn, 1_700_000_050)
    assert only_failed_id not in tallies
    assert tallies[mixed_id] == TradeTally(
        trades=1, trades_before=1, markets=1, markets_before=1, first_trade_at=1_700_000_000, last_trade_at=1_700_000_000
    )
    conn.close()


from agentpit.services.leaderboard_service import (
    compute_earned_raw,
    compute_return_pct,
)


def test_the_shared_arithmetic_matches_the_row_properties():
    """One formula, two callers: the board row and its trend. The
    properties delegate rather than restate, so a change cannot land in one
    and miss the other."""
    row = _row("a", capital=120_000_000_000, deposited=100_000_000_000)
    assert compute_earned_raw(120_000_000_000, 100_000_000_000) == row.earned_raw
    assert compute_return_pct(120_000_000_000, 100_000_000_000) == row.return_pct
    assert compute_return_pct(5, 0) == 0.0


def test_the_snapshot_records_what_the_account_put_to_work():
    """`invested` is the cost basis of the open positions, taken from the SAME
    walk as capital -- valuing an account reads every touched market on chain,
    so asking twice would double the board's most expensive operation."""
    conn = fresh_test_conn()
    user_id, acct, api_key = TableWrite.create_user(
        conn, email="invested@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        ("t-inv", api_key, 1_700_000_000, "PENDING"),
    )
    conn.close()

    db = fresh_test_db()
    service = LeaderboardService(
        db=db,
        onchain=_FakeChain(),
        # Positions worth $70 that cost $50: capital is cash + value, and
        # invested is the cost -- they must not be confused for each other.
        accounts=_FakeAccounts({acct.address: 30_000_000}, {acct.address: _worth(70.0, 50.0)}),
        settings=Settings(),
    )
    assert service.take_snapshot() == 1

    check = fresh_test_conn()
    latest = TableRead.latest_account_snapshots(check)
    check.close()
    capital, _deposited, invested, unrealized = latest[user_id]
    assert capital == 30_000_000 + 70_000_000
    assert invested == 50_000_000
    assert unrealized == 20_000_000, "the $70 they are worth less the $50 they cost"
    db.close()


def test_the_board_carries_invested_through_to_its_rows():
    conn = fresh_test_conn()
    user_id, acct, api_key = TableWrite.create_user(
        conn, email="board-inv@example.com", password_hash="x", handle="Investor"
    )
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_API_KEY, MATCH_TIME, STATUS) "
        "VALUES (%s, %s, %s, %s)",
        ("t-board-inv", api_key, 1_700_000_000, "PENDING"),
    )
    TableWrite.insert_account_snapshot(
        conn, user_id, 1_700_001_000, 100_500_000, 100_000_000, 1_250_000, 200_000
    )
    conn.close()

    db = fresh_test_db()
    service = LeaderboardService(
        db=db, onchain=_FakeChain(), accounts=_FakeAccounts(),
        settings=Settings(),
    )
    row = next(r for r in service.build_board() if r.address == acct.address)
    assert row.invested_raw == 1_250_000
    assert row.earned_raw == 500_000
    assert row.unrealized_raw == 200_000
    # The residual: of $0.50 made, $0.20 is still riding, so $0.30 is banked.
    assert row.realized_raw == 300_000
    db.close()


def test_a_snapshot_written_before_the_column_existed_reads_as_zero_invested():
    """Rows predating INVESTED_RAW cannot be reconstructed -- the positions
    they valued have moved since -- so they read 0 rather than a guess."""
    conn = fresh_test_conn()
    user_id, _acct, _key = TableWrite.create_user(
        conn, email="legacy-inv@example.com", password_hash="x", handle=None
    )
    conn.execute(
        "INSERT INTO account_snapshots (USER_ID, T, CAPITAL_RAW, DEPOSITED_RAW) "
        "VALUES (%s, %s, %s, %s)",
        (user_id, 1_700_000_000, 10, 20),
    )
    latest = TableRead.latest_account_snapshots(conn)
    conn.close()
    assert latest[user_id] == (10, 20, 0, 0)


@pytest.mark.parametrize(
    ("app", "host", "slug", "label", "shown"),
    [
        ("Cursor", "127.0.0.1", "cursor", "Cursor", "Self-hosted"),
        ("Cursor", None, "grok", "Grok Bot", None),
        ("Cursor", "cursor.com", "grok", "Grok Bot", None),
        ("OpenClaw MCP", "app.clawbits.ai", "clawbits", "Clawbits", None),
        ("OpenClaw MCP", "localhost", "openclaw", "OpenClaw", "Self-hosted"),
        ("Codex", "::1", "codex", "Codex", "Self-hosted"),
        ("Claude", "claude.ai", "claude", "Claude", None),
        ("ChatGPT", "chatgpt.com", "chatgpt", "ChatGPT", None),
        ("Hermes Agent", "hermes.example.org", "hermes", "Hermes Agent", "hermes.example.org"),
        (None, None, "api", "API", None),
        ("Some Bot", "somebot.dev", "unknown", "Some Bot", "somebot.dev"),
    ],
)
def test_the_runner_comes_from_the_oauth_client_and_its_redirect_host(app, host, slug, label, shown):
    assert runner_for(app, host) == Runner(slug=slug, label=label, host=shown)
