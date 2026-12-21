"""Mirror the real Polymarket tape: one `tape_prints` row per
last_trade_price WSS event.

A row is a YES print: YES_TOKEN printed at PRICE on SIDE, and NO_TOKEN,
from which `TableRead.TOKEN_PRINTS_CTE` derives the NO print at 1 - p.
Only the price readers read `tape_prints`; the agents' fills live in
`trades`, which held the tape too until it moved here (see
`TableCreate.create_tape_prints_table`).
"""

import secrets
import time

import psycopg

from agentpit.db.table_create import (
    TAPE_RETENTION_SECONDS,
    TableCreate,
    tape_partition_start,
)

#: How tape rows in `trades` are marked. The tape no longer writes there, but
#: a database that held it keeps the rows until
#: `scripts/backfill_tape_prints.py` moves them.
MIRROR_TRADE_STATUS = "MIRRORED"
MIRROR_API_KEY = "mirror-tape"  # opaque, never a real user's api key

#: Prints dated further ahead than this are a broken clock, not a trade.
MAX_CLOCK_SKEW_SECONDS = 86_400

MirroredPrint = tuple[str, str, str, int, int, str, int]

#: Starts of the `tape_prints` partitions this process has seen committed.
_partitions_seen: set[int] = set()


def insert_mirrored_trades(
    conn: psycopg.Connection,
    prints: list[MirroredPrint],
    *,
    now: int | None = None,
) -> int:
    """Write `prints`, (condition, YES token, NO token, price, size, side,
    match time) each. Returns how many were written.

    A print outside the retained window has no partition to land in, and
    one such row would fail the whole batch, so it is skipped: older than
    the retention it would be dropped anyway, and more than a day ahead its
    timestamp is wrong.

    The partitions are normally made ahead of time (at boot and by
    `TableWrite.rotate_tape_partitions`). If one is missing, it is made
    here, so a stalled cleanup loop cannot stop the tape at a week's end.
    """
    now = int(time.time()) if now is None else now
    kept = [p for p in prints if now - TAPE_RETENTION_SECONDS < p[6] <= now + MAX_CLOCK_SKEW_SECONDS]
    if not kept:
        return 0
    needed = {tape_partition_start(p[6]) for p in kept} - _partitions_seen
    if needed:
        # Creating a partition locks `tape_prints` against every reader:
        # never queue for it behind a long one (a backup's dump).
        conn.execute("SET LOCAL lock_timeout = '1s'")
        # Only those that existed before this transaction are known to be
        # committed; one made here is confirmed by the next batch.
        _partitions_seen.update(TableCreate.ensure_tape_partitions(conn, min(needed), max(needed)) & needed)
    with conn.cursor() as cur:
        cur.executemany(
            """
            INSERT INTO tape_prints (
                TRADE_ID, CONDITION_ID, YES_TOKEN, NO_TOKEN, PRICE, TRADE_SIZE, SIDE, MATCH_TIME
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            [
                (
                    f"mirror-{secrets.token_hex(12)}",
                    condition_id,
                    yes_token,
                    no_token,
                    price_micro,
                    size_micro,
                    side,
                    match_time_s,
                )
                for condition_id, yes_token, no_token, price_micro, size_micro, side, match_time_s in kept
            ],
        )
    return len(kept)
