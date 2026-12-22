"""Move the liquidity mirror's price tape out of `trades` into `tape_prints`.

Until this change every Polymarket last-trade print was a `trades` row with
STATUS 'MIRRORED', about 99 tape rows to each agent fill. The code now writes
and reads the tape in `tape_prints` (`TableCreate.create_tape_prints_table`);
this script moves what a database already holds. deploy/README.md, "Moving
the price tape out of trades", is the runbook: the order of the steps and
what each one locks.

    python -m scripts.backfill_tape_prints copy      # 1. before the deploy; 3. again after it
    python -m scripts.backfill_tape_prints check     # every tape row in the window is in tape_prints
    python -m scripts.backfill_tape_prints move      # 4. after the deploy: delete from trades
    python -m scripts.backfill_tape_prints finish --measure   # how long step 5 will lock trades
    python -m scripts.backfill_tape_prints finish    # 5. drop the tape indexes, VACUUM FULL trades

Every step can be run again: a copied row keeps its TRADE_ID and MATCH_TIME,
the primary key of `tape_prints`, so a second copy of it is skipped. `move`
deletes and copies each hour in one transaction, so no row is deleted that is
not in `tape_prints`. Rows older than the oldest partition (past the 30-day
retention) are deleted without a copy; rows dated after the newest partition
are left in `trades` and reported.
"""

from __future__ import annotations

import argparse
import sys
import time
from collections.abc import Callable
from datetime import datetime, timezone

import psycopg
from psycopg.rows import tuple_row

from agentpit.config import Settings
from agentpit.db.table_create import (
    TAPE_PARTITION_SECONDS,
    TAPE_RETENTION_SECONDS,
    TableCreate,
    tape_partition_start,
)

HOUR = 3_600
DAY = 86_400

#: The tape's partial indexes on `trades`, created by the code before this
#: change. `idx_trades_mirrored` is how every step here finds the rows, so all
#: four go last, in `finish`.
TAPE_INDEXES = (
    "idx_trades_mirrored_asset_time",
    "idx_trades_mirrored_maker_asset_time",
    "idx_trades_mirrored_maker_asset_id",
    "idx_trades_mirrored",
)

_COPY_COLUMNS = "TRADE_ID, CONDITION_ID, YES_TOKEN, NO_TOKEN, PRICE, TRADE_SIZE, SIDE, MATCH_TIME"
# A tape row as `tape_prints` holds it. MAKER_ASSET_ID = ASSET_ID marks a row
# written before the mirror recorded the NO token: it prints YES only.
_AS_PRINT = "TRADE_ID, MARKET, ASSET_ID, NULLIF(MAKER_ASSET_ID, ASSET_ID), PRICE, TRADE_SIZE, SIDE, MATCH_TIME"
# A row without a token or a price is not a print; the copy leaves it out.
_IS_PRINT = "ASSET_ID IS NOT NULL AND PRICE IS NOT NULL"

Say = Callable[[str], None]


def _one(conn: psycopg.Connection, query: str, params=None) -> tuple:
    """The first row as a tuple, whatever the connection's row factory."""
    with conn.cursor(row_factory=tuple_row) as cur:
        return cur.execute(query, params).fetchone()


def _run(conn: psycopg.Connection, query: str, params=None) -> int:
    """Run a statement; the rows it changed."""
    with conn.cursor() as cur:
        return cur.execute(query, params).rowcount


def _day(t: int) -> str:
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d")


def window(conn: psycopg.Connection, now: int) -> tuple[int, int]:
    """[first, end): the weeks `tape_prints` keeps at `now`, from the one
    holding `now` less the retention to the one after `now`'s. Creates the
    table, or the partitions it lacks, first.

    The table is created only when it is missing: `CREATE INDEX IF NOT
    EXISTS` takes a SHARE lock even on an index that exists, and after the
    deploy the tape writes to that table every second.
    """
    first = tape_partition_start(now - TAPE_RETENTION_SECONDS)
    end = tape_partition_start(now + TAPE_PARTITION_SECONDS) + TAPE_PARTITION_SECONDS
    if _one(conn, "SELECT to_regclass('tape_prints')")[0] is None:
        TableCreate.create_tape_prints_table(conn, now)
    else:
        with conn.transaction():
            # A new partition locks out the price readers: never queue for it
            # behind a long query.
            conn.execute("SET LOCAL lock_timeout = '5s'")
            TableCreate.ensure_tape_partitions(conn, first, end - 1)
    return first, end


def _chunks(conn: psycopg.Connection, first: int, end: int, step: int):
    """[a, b) ranges of `step` seconds from `first` to `end` that hold tape
    rows, skipping empty ones with one index probe each."""
    cursor = first
    while cursor < end:
        nxt = _one(
            conn,
            "SELECT min(MATCH_TIME) FROM trades WHERE STATUS = 'MIRRORED' AND MATCH_TIME >= %s AND MATCH_TIME < %s",
            (cursor, end),
        )[0]
        if nxt is None:
            return
        a = max(cursor, nxt - nxt % step)
        b = min(a - a % step + step, end)
        yield a, b
        cursor = b


def _outliers(conn: psycopg.Connection, first: int, end: int, say: Say) -> tuple[int, int]:
    """Tape rows in `trades` outside the partitioned window: (older, newer)."""
    older, newer = _one(
        conn,
        "SELECT count(*) FILTER (WHERE MATCH_TIME < %s), count(*) FILTER (WHERE MATCH_TIME >= %s) "
        "FROM trades WHERE STATUS = 'MIRRORED' AND (MATCH_TIME < %s OR MATCH_TIME >= %s)",
        (first, end, first, end),
    )
    if older:
        say(f"{older} tape rows are older than {_day(first)}, past the retention: `move` deletes them uncopied")
    if newer:
        say(f"{newer} tape rows are dated {_day(end)} or later, after the newest partition: left in trades")
    return older, newer


def copy(conn: psycopg.Connection, now: int, *, step: int = HOUR, pause: float = 0.0, say: Say = print) -> int:
    """Copy the tape rows of `trades` in the window into `tape_prints`, an
    hour per transaction. Returns how many rows were new."""
    first, end = window(conn, now)
    _outliers(conn, first, end, say)
    total = day_rows = 0
    day = None
    began = time.monotonic()
    for a, b in _chunks(conn, first, end, step):
        if day is not None and _day(a) != day:
            say(f"{day}: {day_rows} rows copied")
            day_rows = 0
        day = _day(a)
        n = _run(
            conn,
            f"INSERT INTO tape_prints ({_COPY_COLUMNS}) SELECT {_AS_PRINT} FROM trades "
            f"WHERE STATUS = 'MIRRORED' AND MATCH_TIME >= %s AND MATCH_TIME < %s AND {_IS_PRINT} "
            "ON CONFLICT (TRADE_ID, MATCH_TIME) DO NOTHING",
            (a, b),
        )
        day_rows += n
        total += n
        if pause:
            time.sleep(pause)
    if day is not None:
        say(f"{day}: {day_rows} rows copied")
    say(f"copied {total} new rows in {time.monotonic() - began:.0f} s")
    return total


def check(conn: psycopg.Connection, now: int, *, say: Say = print) -> int:
    """How many tape rows in the window are not in `tape_prints`, a day at a
    time. 0 means the copy is complete."""
    first, end = window(conn, now)
    _outliers(conn, first, end, say)
    missing = 0
    for a, b in _chunks(conn, first, end, DAY):
        n = _one(
            conn,
            "SELECT count(*) FROM trades t "
            f"WHERE t.STATUS = 'MIRRORED' AND t.MATCH_TIME >= %s AND t.MATCH_TIME < %s AND {_IS_PRINT} "
            "AND NOT EXISTS (SELECT 1 FROM tape_prints p WHERE p.TRADE_ID = t.TRADE_ID AND p.MATCH_TIME = t.MATCH_TIME)",
            (a, b),
        )[0]
        if n:
            say(f"{_day(a)}: {n} tape rows missing from tape_prints")
        missing += n
    say("every tape row in the window is in tape_prints" if not missing else f"{missing} rows missing: run copy")
    return missing


def tape_still_written(conn: psycopg.Connection, now: int) -> bool:
    """A tape row in `trades` from the last two minutes: the code that
    writes there is still running."""
    return (
        _one(
            conn,
            "SELECT 1 FROM trades WHERE STATUS = 'MIRRORED' AND MATCH_TIME > %s AND MATCH_TIME <= %s LIMIT 1",
            (now - 120, now + 60),
        )
        is not None
    )


def move(conn: psycopg.Connection, now: int, *, step: int = HOUR, pause: float = 0.05, say: Say = print) -> int:
    """Delete the tape rows from `trades`, oldest first: an hour per
    transaction, each deleted row copied into `tape_prints` in the same
    statement unless it is there already. Returns how many rows left
    `trades`."""
    if tape_still_written(conn, now):
        raise SystemExit(
            "tape rows are still being written to trades: deploy the code that writes tape_prints first "
            "(or wait two minutes after it starts)"
        )
    first, end = window(conn, now)
    older, _ = _outliers(conn, first, end, say)
    deleted = 0
    began = time.monotonic()
    while older:
        n = _run(
            conn,
            "DELETE FROM trades WHERE STATUS = 'MIRRORED' AND TRADE_ID = ANY(ARRAY("
            "SELECT TRADE_ID FROM trades WHERE STATUS = 'MIRRORED' AND MATCH_TIME < %s LIMIT 5000))",
            (first,),
        )
        deleted += n
        if not n:
            break
    if deleted:
        say(f"deleted {deleted} expired rows")
    day = None
    day_rows = 0
    for a, b in _chunks(conn, first, end, step):
        if day is not None and _day(a) != day:
            say(f"{day}: {day_rows} rows moved")
            day_rows = 0
        day = _day(a)
        n = _one(
            conn,
            f"""
            WITH gone AS (
                DELETE FROM trades WHERE STATUS = 'MIRRORED' AND MATCH_TIME >= %(a)s AND MATCH_TIME < %(b)s
                RETURNING *
            ), copied AS (
                INSERT INTO tape_prints ({_COPY_COLUMNS})
                SELECT {_AS_PRINT} FROM gone WHERE {_IS_PRINT}
                ON CONFLICT (TRADE_ID, MATCH_TIME) DO NOTHING
            )
            SELECT count(*) FROM gone
            """,
            {"a": a, "b": b},
        )[0]
        day_rows += n
        deleted += n
        if pause:
            time.sleep(pause)
    if day is not None:
        say(f"{day}: {day_rows} rows moved")
    say(f"{deleted} tape rows left trades in {time.monotonic() - began:.0f} s")
    return deleted


def heap_mb(conn: psycopg.Connection) -> float:
    return float(_one(conn, "SELECT pg_relation_size('trades') / 1048576.0")[0])


def measure(conn: psycopg.Connection, *, say: Say = print) -> float:
    """Time one sequential read of `trades`, the part of VACUUM FULL that
    holds the table's lock longest. Takes only the lock a SELECT takes."""
    with conn.transaction():
        conn.execute("SET LOCAL max_parallel_workers_per_gather = 0")
        began = time.monotonic()
        _one(conn, "SELECT count(*) FROM trades")
        took = time.monotonic() - began
    say(f"trades heap {heap_mb(conn):.0f} MB, read in {took:.1f} s: VACUUM FULL holds trades about that long")
    return took


def finish(conn: psycopg.Connection, now: int, *, force: bool = False, say: Say = print) -> None:
    """Drop the tape's indexes from `trades`, then rewrite it with VACUUM
    FULL so its heap is its fills alone.

    VACUUM FULL holds an ACCESS EXCLUSIVE lock on `trades` (no fill, no
    settlement, no board read) while it reads the whole old heap: time it
    first with `measure`. It keeps any deleted row an open transaction can
    still see, so it refuses to run while one is older than five minutes.
    """
    left = _one(conn, "SELECT count(*) FROM trades WHERE STATUS = 'MIRRORED'")[0]
    if left and not force:
        raise SystemExit(f"{left} tape rows are still in trades: run move first (or --force to keep them)")
    with conn.cursor(row_factory=tuple_row) as cur:
        # Only this database's transactions hold back what VACUUM may remove
        # from its tables.
        old = cur.execute(
            "SELECT pid, now() - xact_start, left(query, 80) FROM pg_stat_activity "
            "WHERE datname = current_database() AND xact_start < now() - interval '5 minutes' "
            "AND pid <> pg_backend_pid()"
        ).fetchall()
    if old and not force:
        for pid, age, query in old:
            say(f"pid {pid}, transaction open for {age}: {query}")
        raise SystemExit("an old transaction would keep the deleted rows: wait for it to end (or --force)")
    for name in TAPE_INDEXES:
        began = time.monotonic()
        conn.execute(f"DROP INDEX CONCURRENTLY IF EXISTS {name}")
        say(f"dropped {name} in {time.monotonic() - began:.1f} s")
    before = heap_mb(conn)
    began = time.monotonic()
    conn.execute("SET lock_timeout = '5s'")
    try:
        conn.execute("VACUUM (FULL, ANALYZE) trades")
    finally:
        conn.execute("RESET lock_timeout")
    distinct = _one(conn, "SELECT n_distinct FROM pg_stats WHERE tablename = 'trades' AND attname = 'maker_api_key'")
    say(
        f"VACUUM FULL took {time.monotonic() - began:.1f} s: trades heap {before:.0f} MB -> {heap_mb(conn):.0f} MB, "
        f"maker_api_key n_distinct {distinct[0] if distinct else None} (pinned at 1000)"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=("copy", "check", "move", "finish"))
    parser.add_argument("--pause", type=float, default=None, help="seconds between hours (copy, move)")
    parser.add_argument("--measure", action="store_true", help="finish: only time a read of trades")
    parser.add_argument("--force", action="store_true", help="finish: skip its safety checks")
    args = parser.parse_args()
    now = int(time.time())
    # Autocommit: each hour is its own transaction, and VACUUM and DROP INDEX
    # CONCURRENTLY cannot run inside one. No DbSession: it would run the
    # whole schema DDL against a live database (see its create_tables).
    with psycopg.connect(Settings().database_url, autocommit=True) as conn:
        # Whatever the server or role sets, a step is never cut short
        # halfway: each statement is bounded by an hour of tape anyway.
        conn.execute("SET statement_timeout = 0")
        if args.step == "copy":
            copy(conn, now, pause=args.pause or 0.0)
        elif args.step == "check":
            sys.exit(1 if check(conn, now) else 0)
        elif args.step == "move":
            move(conn, now, pause=0.05 if args.pause is None else args.pause)
        elif args.measure:
            measure(conn)
        else:
            finish(conn, now, force=args.force)


if __name__ == "__main__":
    main()
