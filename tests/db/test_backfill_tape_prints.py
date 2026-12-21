"""`scripts/backfill_tape_prints.py` on a database that still holds the tape
in `trades`, the way production does before the move."""

import time

import psycopg
import pytest

from agentpit.db.row_factory import ci_dict_row
from agentpit.liquidity.tape import MIRROR_API_KEY
from scripts import backfill_tape_prints as move_tape
from tests.db_helpers import TEST_DSN, fresh_test_conn

DAY = 86_400
NOW = int(time.time())

#: The tape's indexes on `trades` as the code before the move created them.
_OLD_INDEXES = (
    "CREATE INDEX IF NOT EXISTS idx_trades_mirrored ON trades(MATCH_TIME) WHERE STATUS = 'MIRRORED'",
    "CREATE INDEX IF NOT EXISTS idx_trades_mirrored_maker_asset_id ON trades(MAKER_ASSET_ID) WHERE STATUS = 'MIRRORED'",
    "CREATE INDEX IF NOT EXISTS idx_trades_mirrored_asset_time ON trades(ASSET_ID, MATCH_TIME DESC) "
    "WHERE STATUS = 'MIRRORED'",
    "CREATE INDEX IF NOT EXISTS idx_trades_mirrored_maker_asset_time ON trades(MAKER_ASSET_ID, MATCH_TIME DESC) "
    "WHERE STATUS = 'MIRRORED'",
)


def _tape_row(conn, trade_id, at, *, yes="y", no="n", price=400_000):
    conn.execute(
        "INSERT INTO trades (TRADE_ID, TAKER_ORDER_ID, MAKER_ORDERS, MARKET, ASSET_ID, MAKER_ASSET_ID, MATCH_KIND, "
        "PRICE, TRADE_SIZE, REMAINING_SIZE, SIDE, STATUS, MATCH_TIME, TRANSACTION_HASH, BUCKET_INDEX, FEE_RATE_BPS, "
        "TAKER_API_KEY, MAKER_API_KEY) VALUES (%s, '', '[]', 'c', %s, %s, 'NORMAL', %s, 7, 0, 'BUY', 'MIRRORED', %s, "
        "'', 0, 0, %s, %s)",
        (trade_id, yes, no, price, at, MIRROR_API_KEY, MIRROR_API_KEY),
    )


@pytest.fixture()
def old_db():
    """Fills, and the tape in `trades`: two prints in the window, one from
    before the NO token was recorded, one row that is no print, one past the
    retention and one dated weeks ahead."""
    conn = fresh_test_conn()
    for statement in _OLD_INDEXES:
        conn.execute(statement)
    conn.execute(
        "INSERT INTO trades (TRADE_ID, ASSET_ID, PRICE, MATCH_TIME, STATUS, TAKER_API_KEY, MAKER_API_KEY) VALUES "
        "('fill', 'y', 550000, %s, 'CONFIRMED', 'agent', 'house')",
        (NOW - DAY,),
    )
    _tape_row(conn, "mirror-a", NOW - 10 * DAY)
    _tape_row(conn, "mirror-b", NOW - 3_600, price=410_000)
    _tape_row(conn, "mirror-legacy", NOW - 2 * DAY, no="y")
    _tape_row(conn, "mirror-blank", NOW - 3 * DAY, yes=None)
    _tape_row(conn, "mirror-expired", NOW - 40 * DAY)
    _tape_row(conn, "mirror-ahead", NOW + 30 * DAY)
    yield conn
    conn.close()


def _tape(conn):
    return {
        r["TRADE_ID"]: (r["YES_TOKEN"], r["NO_TOKEN"], r["PRICE"], r["MATCH_TIME"])
        for r in conn.execute("SELECT * FROM tape_prints").fetchall()
    }


def _left_in_trades(conn):
    return {r["TRADE_ID"] for r in conn.execute("SELECT TRADE_ID FROM trades").fetchall()}


def test_copy_copies_the_window_once_and_reports_what_it_leaves(old_db):
    said = []
    assert move_tape.copy(old_db, NOW, say=said.append) == 3
    assert move_tape.copy(old_db, NOW, say=said.append) == 0
    assert _tape(old_db) == {
        "mirror-a": ("y", "n", 400_000, NOW - 10 * DAY),
        "mirror-b": ("y", "n", 410_000, NOW - 3_600),
        "mirror-legacy": ("y", None, 400_000, NOW - 2 * DAY),
    }
    assert any("past the retention" in s for s in said)
    assert any("after the newest partition" in s for s in said)
    assert len(_left_in_trades(old_db)) == 7  # copy deletes nothing


def test_check_finds_a_tape_row_written_after_the_copy(old_db):
    move_tape.copy(old_db, NOW, say=lambda _: None)
    assert move_tape.check(old_db, NOW, say=lambda _: None) == 0
    _tape_row(old_db, "mirror-late", NOW - 5 * DAY)
    assert move_tape.check(old_db, NOW, say=lambda _: None) == 1


def test_move_refuses_while_the_old_code_still_writes_the_tape_to_trades(old_db):
    _tape_row(old_db, "mirror-now", NOW - 10)
    with pytest.raises(SystemExit):
        move_tape.move(old_db, NOW, say=lambda _: None)
    assert "mirror-now" in _left_in_trades(old_db)


def test_move_deletes_each_tape_row_with_its_copy_and_keeps_the_fills(old_db):
    move_tape.copy(old_db, NOW, say=lambda _: None)
    _tape_row(old_db, "mirror-gap", NOW - 1_800)  # after the copy, before the writer moved
    assert move_tape.move(old_db, NOW, pause=0, say=lambda _: None) == 6
    assert _left_in_trades(old_db) == {"fill", "mirror-ahead"}
    assert set(_tape(old_db)) == {"mirror-a", "mirror-b", "mirror-legacy", "mirror-gap"}
    assert move_tape.move(old_db, NOW, pause=0, say=lambda _: None) == 0


def test_finish_drops_the_tape_indexes_and_rewrites_trades(old_db):
    move_tape.copy(old_db, NOW, say=lambda _: None)
    move_tape.move(old_db, NOW, pause=0, say=lambda _: None)
    with psycopg.connect(TEST_DSN, autocommit=True, row_factory=ci_dict_row) as conn:
        with pytest.raises(SystemExit):  # mirror-ahead is still there
            move_tape.finish(conn, NOW, say=lambda _: None)
        conn.execute("DELETE FROM trades WHERE TRADE_ID = 'mirror-ahead'")
        assert move_tape.measure(conn, say=lambda _: None) >= 0
        said = []
        move_tape.finish(conn, NOW, say=said.append)
        names = {r["INDEXNAME"] for r in conn.execute(
            "SELECT indexname AS INDEXNAME FROM pg_indexes WHERE tablename = 'trades'").fetchall()}
    assert not names & {"idx_trades_mirrored", "idx_trades_mirrored_asset_time",
                        "idx_trades_mirrored_maker_asset_time", "idx_trades_mirrored_maker_asset_id"}
    assert "idx_trades_fills_taker_time" in names
    assert _left_in_trades(old_db) == {"fill"}
    assert "n_distinct 1000.0" in said[-1]
