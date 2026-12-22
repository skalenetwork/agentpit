"""The mirror's tape in `tape_prints`: what the writer keeps, and how the
weekly partitions are made ahead and dropped past the retention."""

import time

import psycopg

from agentpit.api.app import _run_order_cleanup
from agentpit.config import Settings
from agentpit.db.table_create import (
    TAPE_PARTITION_SECONDS,
    TAPE_RETENTION_SECONDS,
    TableCreate,
    tape_partition_name,
    tape_partition_start,
)
from agentpit.db.table_write import TableWrite
from agentpit.liquidity import tape
from tests.db_helpers import TEST_DSN, fresh_test_db

DAY = 86_400


def _tape(db):
    with db.read() as conn:
        return conn.execute(
            "SELECT CONDITION_ID, YES_TOKEN, NO_TOKEN, PRICE, TRADE_SIZE, SIDE, MATCH_TIME, TRADE_ID "
            "FROM tape_prints ORDER BY MATCH_TIME"
        ).fetchall()


def test_the_writer_writes_the_tape_to_its_own_table_and_never_to_trades():
    db = fresh_test_db()
    now = int(time.time())
    with db.write() as conn:
        written = tape.insert_mirrored_trades(conn, [
            ("0xc", "yes", "no", 470_000, 1_000_000, "SELL", now - 10),
            ("0xc", "yes", "no", 480_000, 2_500_000, "BUY", now - 5),
        ])
    assert written == 2
    rows = _tape(db)
    assert [tuple(r.values())[:7] for r in rows] == [
        ("0xc", "yes", "no", 470_000, 1_000_000, "SELL", now - 10),
        ("0xc", "yes", "no", 480_000, 2_500_000, "BUY", now - 5),
    ]
    assert all(r["TRADE_ID"].startswith("mirror-") for r in rows)
    with db.read() as conn:
        assert conn.execute("SELECT count(*) AS N FROM trades").fetchone()["N"] == 0


def test_the_writer_skips_a_print_outside_the_retained_window_instead_of_failing_the_batch():
    db = fresh_test_db()
    now = int(time.time())
    with db.write() as conn:
        written = tape.insert_mirrored_trades(conn, [
            ("0xc", "yes", "no", 400_000, 1, "BUY", now - TAPE_RETENTION_SECONDS - 1),  # past the retention
            ("0xc", "yes", "no", 410_000, 1, "BUY", now - 1),
            ("0xc", "yes", "no", 420_000, 1, "BUY", now + 2 * DAY),  # a clock two days ahead
        ])
    assert written == 1
    assert [r["PRICE"] for r in _tape(db)] == [410_000]


def test_the_writer_makes_a_missing_partition_so_the_tape_never_stops_at_a_weeks_end():
    db = fresh_test_db()
    later = int(time.time()) + 400 * DAY  # a week no boot or rotation has made yet
    name = tape_partition_name(tape_partition_start(later))
    try:
        with db.write() as conn:
            assert conn.execute("SELECT to_regclass(%s) AS R", (name,)).fetchone()["R"] is None
            assert tape.insert_mirrored_trades(conn, [("0xc", "y", "n", 1, 1, "BUY", later)], now=later) == 1
        assert [r["MATCH_TIME"] for r in _tape(db)] == [later]
    finally:
        with db.write() as conn:
            conn.execute(f"DROP TABLE IF EXISTS {name}")


def test_rotation_keeps_a_week_ahead_and_drops_only_partitions_past_the_retention():
    db = fresh_test_db()
    now = int(time.time())
    with db.write() as conn:
        TableCreate.ensure_tape_partitions(conn, now - 60 * DAY, now - 60 * DAY)
        tape.insert_mirrored_trades(conn, [("0xc", "y", "n", 1, 1, "BUY", now - TAPE_RETENTION_SECONDS + 60)])
    with db.write() as conn:
        dropped = TableWrite.rotate_tape_partitions(conn, now)
    assert tape_partition_name(tape_partition_start(now - 60 * DAY)) in dropped
    with db.read() as conn:
        left = TableCreate.tape_partitions(conn).values()
        ends = sorted(hi for _, hi in left)
        assert min(lo for lo, _ in left) > now - TAPE_RETENTION_SECONDS - TAPE_PARTITION_SECONDS
        assert ends[-1] > now + TAPE_PARTITION_SECONDS  # next week is there already
        assert all(hi > now - TAPE_RETENTION_SECONDS for hi in ends)
    assert len(_tape(db)) == 1  # 30 days less a minute old: kept


def test_rotation_gives_up_on_a_busy_lock_rather_than_queue_every_price_read_behind_it():
    """A backup's dump holds a lock on every table for minutes. Waiting for
    it, the DROP's ACCESS EXCLUSIVE request would hold up every price read
    and tape write queued after it: rotation waits a second, lets the rest
    of the cleanup pass commit, and the next pass drops the partition."""
    db = fresh_test_db()
    now = int(time.time())
    expired = now - 90 * DAY
    with db.write() as conn:
        TableCreate.ensure_tape_partitions(conn, expired, expired)
        conn.execute(
            "INSERT INTO orders (ORDER_ID, API_KEY, STATUS, REMAINING_AMOUNT, EXPIRATION, CREATED_AT) "
            "VALUES ('due', 'a', 'live', 1, 1000, 0)"
        )
    name = tape_partition_name(tape_partition_start(expired))
    dump = psycopg.connect(TEST_DSN)  # a transaction reading the tape, like pg_dump
    dump.execute("SELECT count(*) FROM tape_prints").fetchone()
    try:
        began = time.monotonic()
        _run_order_cleanup(db, Settings())
        assert time.monotonic() - began < 5
        with db.read() as conn:
            assert conn.execute("SELECT to_regclass(%s) AS R", (name,)).fetchone()["R"] is not None
            assert conn.execute("SELECT STATUS FROM orders WHERE ORDER_ID = 'due'").fetchone()["STATUS"] != "live"
    finally:
        dump.close()
    _run_order_cleanup(db, Settings())
    with db.read() as conn:
        assert conn.execute("SELECT to_regclass(%s) AS R", (name,)).fetchone()["R"] is None


def test_a_reader_is_not_blocked_while_rotation_has_nothing_to_do():
    """Most passes change nothing; they must take no lock a reader waits on."""
    db = fresh_test_db()
    now = int(time.time())
    with db.write() as conn:
        TableWrite.rotate_tape_partitions(conn, now)  # settle
    reader = psycopg.connect(TEST_DSN, autocommit=True)
    reader.execute("SET lock_timeout = '1s'")
    try:
        with db.write() as conn:
            assert TableWrite.rotate_tape_partitions(conn, now) == []
            # Still inside the rotation's transaction: a reader gets through.
            reader.execute("SELECT count(*) FROM tape_prints").fetchone()
    finally:
        reader.close()
