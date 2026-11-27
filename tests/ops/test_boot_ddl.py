"""Boot DDL against a held table lock, the way a backup's pg_dump holds one."""
import logging

import psycopg
import psycopg.errors
import pytest

from agentpit.ops.boot import run_boot_ddl
from tests.db_helpers import TEST_DSN, fresh_test_db


def _alter(conn) -> None:
    # Takes ACCESS EXCLUSIVE even when the column already exists.
    conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS boot_ddl_probe INTEGER")


@pytest.fixture
def db():
    # Before any lock is taken: building a session runs DDL of its own.
    return fresh_test_db()


@pytest.fixture
def dump_like_lock(db):
    """An open transaction holding ACCESS SHARE on users, as pg_dump does."""
    holder = psycopg.connect(TEST_DSN, application_name="pg_dump-stand-in")
    holder.execute("BEGIN")
    holder.execute("SELECT 1 FROM users LIMIT 1")
    yield holder
    holder.close()


def test_a_held_lock_is_waited_for_loudly_and_retried(db, dump_like_lock, caplog):
    sleeps: list[float] = []

    def release_then_sleep(seconds):
        sleeps.append(seconds)
        dump_like_lock.rollback()  # the "dump" finishes during the wait

    with caplog.at_level(logging.ERROR, logger="agentpit.ops.boot"):
        run_boot_ddl(db, _alter, lock_timeout_ms=200, max_wait_seconds=60, sleep=release_then_sleep)
    assert sleeps == [5.0]
    msgs = [r.getMessage() for r in caplog.records]
    assert any("waiting for a table lock" in m and "pg_dump-stand-in" in m for m in msgs)
    with psycopg.connect(TEST_DSN) as c:
        c.execute("ALTER TABLE users DROP COLUMN IF EXISTS boot_ddl_probe")


def test_a_lock_that_never_frees_fails_the_boot_after_the_wait(db, dump_like_lock, caplog):
    t = [0.0]

    def tick(seconds):
        t[0] += seconds

    with caplog.at_level(logging.ERROR, logger="agentpit.ops.boot"):
        with pytest.raises(psycopg.errors.LockNotAvailable):
            run_boot_ddl(db, _alter, lock_timeout_ms=100, max_wait_seconds=12,
                         clock=lambda: t[0], sleep=tick)
    assert any("giving up" in r.getMessage() for r in caplog.records)
    assert t[0] >= 12


def test_without_contention_it_applies_once(db):
    run_boot_ddl(db, _alter, lock_timeout_ms=200, max_wait_seconds=1)
    with psycopg.connect(TEST_DSN) as c:
        c.execute("ALTER TABLE users DROP COLUMN IF EXISTS boot_ddl_probe")
