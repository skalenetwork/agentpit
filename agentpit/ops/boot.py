"""Boot-time schema DDL that waits for locks visibly instead of forever.

`create_all_tables` runs ALTER TABLE ... IF NOT EXISTS on every boot, and an
ALTER TABLE takes an ACCESS EXCLUSIVE lock before it even checks whether
there is anything to do. A running `pg_dump` (the 6-hourly backup) holds
ACCESS SHARE on every table for the whole dump, so without a lock timeout a
deploy that lands during a backup waits silently for the dump to finish --
and while it waits, its queued exclusive request blocks every other query on
that table too.

With `lock_timeout` the boot gives up the lock attempt after a few seconds,
logs ERROR naming who holds the lock, sleeps and tries the whole transaction
again (it rolled back, so nothing is half-applied), until
`boot_lock_wait_seconds` have passed, then raises so the container restarts
loudly rather than hanging. Deploys should still not start during a backup:
run them under the backup's flock (deploy/README.md).
"""
import logging
import time
from collections.abc import Callable

import psycopg
import psycopg.errors

log = logging.getLogger(__name__)

_BLOCKERS = """
SELECT DISTINCT a.pid, a.application_name, a.state, left(a.query, 120) AS query,
       now() - a.query_start AS running_for
FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
WHERE l.granted AND l.relation IS NOT NULL AND a.pid <> pg_backend_pid()
  AND a.datname = current_database()
  AND l.mode IN ('AccessShareLock', 'RowShareLock', 'RowExclusiveLock',
                 'ShareUpdateExclusiveLock', 'ShareLock', 'ShareRowExclusiveLock',
                 'ExclusiveLock', 'AccessExclusiveLock')
ORDER BY running_for DESC NULLS LAST
LIMIT 5
"""


def _describe_blockers(db) -> str:
    try:
        with db.read() as conn:
            rows = conn.execute(_BLOCKERS).fetchall()
    except Exception as exc:  # diagnostics only
        return f"(could not list lock holders: {type(exc).__name__})"
    if not rows:
        return "(no other session holds a table lock now)"
    return "; ".join(
        f"pid {r['pid']} {r['application_name'] or '-'} {r['state']} "
        f"for {r['running_for']}: {r['query']}"
        for r in rows
    )


def run_boot_ddl(
    db,
    apply: Callable[[psycopg.Connection], None],
    *,
    lock_timeout_ms: int,
    max_wait_seconds: float,
    retry_delay_seconds: float = 5.0,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
) -> None:
    """Run `apply(conn)` in one write transaction with no statement timeout
    and `lock_timeout_ms`, retrying on a lock timeout until `max_wait_seconds`."""
    deadline = clock() + max_wait_seconds
    attempt = 0
    while True:
        attempt += 1
        try:
            with db.write() as conn:
                # Schema changes may index or rewrite a large table; they get
                # no statement timeout. SET LOCAL ends with this transaction.
                conn.execute("SET LOCAL statement_timeout = 0")
                conn.execute(f"SET LOCAL lock_timeout = {int(lock_timeout_ms)}")
                apply(conn)
            if attempt > 1:
                log.warning("boot schema changes applied on attempt %d", attempt)
            return
        except psycopg.errors.LockNotAvailable:
            blockers = _describe_blockers(db)
            if clock() >= deadline:
                log.error(
                    "boot schema changes could not get their locks for %.0fs; giving up. "
                    "Holders: %s", max_wait_seconds, blockers,
                )
                raise
            log.error(
                "boot schema changes are waiting for a table lock (attempt %d; a backup "
                "pg_dump is the usual holder). Holders: %s", attempt, blockers,
            )
            sleep(retry_delay_seconds)
