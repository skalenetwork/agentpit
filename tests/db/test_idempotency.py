"""idempotency_keys: a (api_key, client_order_id) claim is unique per user,
looks up its order id and the MCP trade's request hash, and is purged by age."""

import psycopg
import pytest

from agentpit.config import Settings
from agentpit.db.session import DbSession
from agentpit.db.table_create import TableCreate
from agentpit.db.table_read import OrderSize, TableRead
from agentpit.db.table_write import TableWrite


def test_claim_is_unique_and_looked_up():
    db = DbSession(Settings().database_url)
    with db.write() as conn:
        TableWrite.claim_idempotency_key(
            conn, api_key="k1", client_order_id="c1", order_id="0xaaa", created_at=100
        )
    with db.read() as conn:
        assert TableRead.get_idempotency_order_id(conn, "k1", "c1") == "0xaaa"

    with pytest.raises(psycopg.errors.UniqueViolation):
        with db.write() as conn:
            TableWrite.claim_idempotency_key(
                conn, api_key="k1", client_order_id="c1", order_id="0xbbb",
                created_at=200,
            )

    # Same client_order_id under a different api_key is independent.
    with db.write() as conn:
        TableWrite.claim_idempotency_key(
            conn, api_key="k2", client_order_id="c1", order_id="0xccc", created_at=100
        )
    with db.read() as conn:
        assert TableRead.get_idempotency_order_id(conn, "k2", "c1") == "0xccc"


def test_get_idempotency_order_id_missing_returns_none():
    db = DbSession(Settings().database_url)
    with db.read() as conn:
        assert TableRead.get_idempotency_order_id(conn, "nope", "nope") is None


def test_purge_idempotency_keys_removes_old():
    db = DbSession(Settings().database_url)
    with db.write() as conn:
        TableWrite.claim_idempotency_key(
            conn, api_key="k", client_order_id="old", order_id="0x1", created_at=100
        )
        TableWrite.claim_idempotency_key(
            conn, api_key="k", client_order_id="new", order_id="0x2", created_at=900
        )
        removed = TableWrite.purge_idempotency_keys(conn, before_ts=500)
    assert removed == 1
    with db.read() as conn:
        assert TableRead.get_idempotency_order_id(conn, "k", "old") is None
        assert TableRead.get_idempotency_order_id(conn, "k", "new") == "0x2"


def test_run_order_cleanup_purges_idempotency_keys():
    import time as _time

    from agentpit.api.app import _run_order_cleanup

    db = DbSession(Settings().database_url)
    settings = Settings()
    now = int(_time.time())
    with db.write() as conn:
        TableWrite.claim_idempotency_key(
            conn, api_key="k", client_order_id="stale", order_id="0x1",
            created_at=now - settings.idempotency_key_retention_seconds - 10,
        )
        TableWrite.claim_idempotency_key(
            conn, api_key="k", client_order_id="fresh", order_id="0x2",
            created_at=now,
        )
    _run_order_cleanup(db, settings)
    with db.read() as conn:
        assert TableRead.get_idempotency_order_id(conn, "k", "stale") is None
        assert TableRead.get_idempotency_order_id(conn, "k", "fresh") == "0x2"


def test_a_claim_keeps_the_request_hash_it_was_given_and_null_without_one():
    db = DbSession(Settings().database_url)
    with db.write() as conn:
        TableWrite.claim_idempotency_key(
            conn, api_key="kh", client_order_id="mcp", order_id="0x1", created_at=100,
            request_hash="ab" * 32,
        )
        TableWrite.claim_idempotency_key(
            conn, api_key="kh", client_order_id="rest", order_id="0x2", created_at=100
        )
    with db.read() as conn:
        assert TableRead.get_idempotency_claim(conn, "kh", "mcp") == ("0x1", "ab" * 32)
        assert TableRead.get_idempotency_claim(conn, "kh", "rest") == ("0x2", None)
        assert TableRead.get_idempotency_claim(conn, "kh", "nope") is None
        # The order-id lookup REST uses is unchanged by the hash.
        assert TableRead.get_idempotency_order_id(conn, "kh", "mcp") == "0x1"


class _RollBack(Exception):
    pass


def test_the_request_hash_column_is_added_to_a_table_from_before_it():
    db = DbSession(Settings().database_url)
    # The old table is built in a scratch schema and the whole transaction is
    # rolled back: dropping the column from the shared table would leave a
    # dead attribute behind on every run and lock out other sessions.
    with pytest.raises(_RollBack):
        with db.write() as conn:
            conn.execute("CREATE SCHEMA idempotency_scratch")
            conn.execute("SET LOCAL search_path = idempotency_scratch")
            conn.execute(
                "CREATE TABLE idempotency_keys (API_KEY TEXT NOT NULL, CLIENT_ORDER_ID TEXT NOT NULL, "
                "ORDER_ID TEXT NOT NULL, CREATED_AT BIGINT NOT NULL, PRIMARY KEY (API_KEY, CLIENT_ORDER_ID))"
            )
            conn.execute(
                "INSERT INTO idempotency_keys (API_KEY, CLIENT_ORDER_ID, ORDER_ID, CREATED_AT) "
                "VALUES ('kc', 'old', '0x8', 1)"
            )

            TableCreate.create_idempotency_keys_table(conn)
            TableWrite.claim_idempotency_key(
                conn, api_key="kc", client_order_id="c", order_id="0x9", created_at=1, request_hash="h"
            )

            column = conn.execute(
                "SELECT is_nullable, column_default FROM information_schema.columns "
                "WHERE table_schema = 'idempotency_scratch' AND table_name = 'idempotency_keys' "
                "AND column_name = 'request_hash'"
            ).fetchone()
            assert column is not None
            assert (column["is_nullable"], column["column_default"]) == ("YES", None)
            assert TableRead.get_idempotency_claim(conn, "kc", "old") == ("0x8", None)
            assert TableRead.get_idempotency_claim(conn, "kc", "c") == ("0x9", "h")
            raise _RollBack


def test_get_order_size_reads_the_outcome_shares_of_either_side():
    db = DbSession(Settings().database_url)
    with db.write() as conn:
        for order_id, side, maker, taker in (("0xb", "BUY", 4_000_000, 10_000_000), ("0xs", "SELL", 7_000_000, 3_500_000)):
            conn.execute(
                "INSERT INTO orders (ORDER_ID, SIDE, STATUS, MAKER_AMOUNT, TAKER_AMOUNT, REMAINING_AMOUNT) "
                "VALUES (%s, %s, 'live', %s, %s, %s)",
                (order_id, side, maker, taker, 1_000_000),
            )
    with db.read() as conn:
        assert TableRead.get_order_size(conn, "0xb") == OrderSize("live", 10_000_000, 1_000_000)
        assert TableRead.get_order_size(conn, "0xs") == OrderSize("live", 7_000_000, 1_000_000)
        assert TableRead.get_order_size(conn, "0xnone") is None
