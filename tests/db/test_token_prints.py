"""A price print is "this token traded at this price", from Polymarket's tape
only. A tape row is a YES print that names the NO token, which prints at
MICRO - p on the opposite side. Agent fills never print.
"""

from __future__ import annotations

import uuid
from typing import Any

import pytest

from agentpit.datastructures.match_leg import MICRO
from agentpit.db.table_create import TableCreate
from agentpit.db.table_read import TableRead
from tests.db_helpers import fresh_test_conn, insert_tape_print


@pytest.fixture()
def db() -> Any:
    conn = fresh_test_conn()
    yield conn
    conn.close()


def _prints(db, tokens):
    rows = db.execute(
        TableRead.TOKEN_PRINTS_CTE
        + "SELECT TOKEN_ID, MATCH_TIME, PRICE, TRADE_SIZE, SIDE FROM prints "
        "ORDER BY TOKEN_ID, MATCH_TIME",
        (list(tokens), list(tokens)),
    ).fetchall()
    return [(r["TOKEN_ID"], int(r["PRICE"]), r["SIDE"]) for r in rows]


def test_a_tape_print_prints_yes_and_no_summing_to_one_dollar(db):
    insert_tape_print(db, "y", "n", 300_000, 1000, side="BUY")
    got = _prints(db, ["y", "n"])
    assert got == [("n", 700_000, "SELL"), ("y", 300_000, "BUY")]
    assert sum(p for _, p, _ in got) == MICRO


def test_a_tape_row_written_before_the_no_token_prints_once(db):
    insert_tape_print(db, "y", None, 250_000, 1000, side="SELL")
    assert _prints(db, ["y", "n"]) == [("y", 250_000, "SELL")]


def test_agent_fills_never_print(db):
    for kind, status in (
        ("NORMAL", "CONFIRMED"),
        ("MINT", "PENDING"),
        ("MERGE", "matched"),
        ("MINT", "FAILED"),
    ):
        db.execute(
            "INSERT INTO trades (TRADE_ID, ASSET_ID, MAKER_ASSET_ID, MATCH_KIND, SIDE, PRICE, TRADE_SIZE, STATUS, "
            "MATCH_TIME, TAKER_API_KEY, MAKER_API_KEY) VALUES (%s, 'y', 'n', %s, 'BUY', 300000, 100, %s, 1000, 'tk', 'mk')",
            (uuid.uuid4().hex, kind, status),
        )
    assert _prints(db, ["y", "n"]) == []


def test_the_tape_is_out_of_trades(db):
    """`trades` holds the agents' fills only: boot makes none of the tape's
    partial indexes there (`scripts/backfill_tape_prints.py finish` drops
    them from a database that had them), and the tape's own table is
    partitioned on MATCH_TIME."""
    for name in ("idx_trades_mirrored", "idx_trades_mirrored_asset_time",
                 "idx_trades_mirrored_maker_asset_time", "idx_trades_mirrored_maker_asset_id"):
        db.execute(f"DROP INDEX IF EXISTS {name}")
    TableCreate.create_all_tables(db)
    trades = {
        r["INDEXNAME"]
        for r in db.execute("SELECT indexname AS INDEXNAME FROM pg_indexes WHERE tablename = 'trades'").fetchall()
    }
    assert not {i for i in trades if "mirrored" in i}
    assert "idx_trades_asset_id" in trades
    kind = db.execute("SELECT relkind AS K FROM pg_class WHERE relname = 'tape_prints'").fetchone()
    assert kind["K"] == "p"


def test_the_last_print_of_a_token_is_one_index_probe_per_side_and_partition(db):
    """Without these the tape seq-scans every partition on every chart load
    (measured at 132 ms over 458k rows to return 21 points, back in `trades`)."""
    defs = {
        r["INDEXNAME"]: r["INDEXDEF"]
        for r in db.execute(
            "SELECT indexname AS INDEXNAME, indexdef AS INDEXDEF FROM pg_indexes WHERE tablename = 'tape_prints'"
        ).fetchall()
    }
    assert "(yes_token, match_time DESC)" in defs["idx_tape_prints_yes_time"]
    assert "(no_token, match_time DESC)" in defs["idx_tape_prints_no_time"]
    # Each partition gets them too.
    name = next(iter(TableCreate.tape_partitions(db)))
    on_partition = db.execute(
        "SELECT count(*) AS N FROM pg_indexes WHERE tablename = %s AND indexdef LIKE '%%match_time DESC%%'", (name,)
    ).fetchone()
    assert on_partition["N"] == 2


def _valid(db, name: str) -> bool:
    return db.execute(
        "SELECT indisvalid AS VALID FROM pg_index WHERE indexrelid = to_regclass(%s)", (name,)
    ).fetchone()["VALID"]


def test_startup_rebuilds_the_fills_index_left_invalid(db):
    """A cancelled CREATE INDEX CONCURRENTLY leaves the index INVALID, and a
    plain IF NOT EXISTS would keep it so."""
    name = "idx_trades_fills_taker_time"
    db.execute("UPDATE pg_index SET indisvalid = false WHERE indexrelid = to_regclass(%s)", (name,))
    assert not _valid(db, name)

    TableCreate.create_all_tables(db)

    assert _valid(db, name)
