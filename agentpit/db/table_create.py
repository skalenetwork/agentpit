# No global lock: DbSession.read()/write() (session.py) each check out their
# own connection from the pool, so the methods below may run concurrently
# across threads — every one of them operates only on the connection it is
# given.

import re
import time
from datetime import datetime, timezone

import psycopg
from eth_utils.crypto import keccak
from psycopg import sql
from psycopg.rows import tuple_row

from agentpit.datastructures.market_state import MarketState
from agentpit.onchain.ctf_ids import condition_id

_DAY = 86_400
#: The tape keeps at least this much history; a partition is dropped once
#: every print in it is older.
TAPE_RETENTION_SECONDS = 30 * _DAY
#: One partition per week, Monday 00:00 UTC to the next. Daily partitions
#: were measured too: a token is looked up on both the YES and the NO
#: column, and the column that never holds it is probed in every partition,
#: so 31 of them made a 100-token last-price lookup 5x slower than one
#: table, against 2x with weekly ones.
TAPE_PARTITION_SECONDS = 7 * _DAY
#: 1970-01-05, the first Monday after the epoch, is day 4.
_FIRST_MONDAY = 4 * _DAY


def tape_partition_start(t: int) -> int:
    """Start (epoch seconds) of the tape partition holding a print at `t`."""
    return t - (t - _FIRST_MONDAY) % TAPE_PARTITION_SECONDS


def tape_partition_name(start: int) -> str:
    return "tape_prints_" + datetime.fromtimestamp(start, timezone.utc).strftime("%Y%m%d")


class TableCreate:
    @staticmethod
    def create_trades_table(conn: psycopg.Connection) -> None:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS trades (
                TRADE_ID TEXT PRIMARY KEY,
                TAKER_ORDER_ID TEXT,
                MAKER_ORDERS TEXT,
                MARKET TEXT,
                ASSET_ID TEXT,
                PRICE BIGINT,
                TRADE_SIZE BIGINT,
                REMAINING_SIZE BIGINT,
                SIDE TEXT,
                STATUS TEXT,
                MATCH_TIME BIGINT,
                TRANSACTION_HASH TEXT,
                BUCKET_INDEX INTEGER,
                FEE_RATE_BPS BIGINT,
                TAKER_API_KEY TEXT,
                MAKER_API_KEY TEXT
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_trades_taker_api_key "
            "ON trades(TAKER_API_KEY)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_trades_maker_api_key "
            "ON trades(MAKER_API_KEY)"
        )
        # The token the MAKER moved. Equal to ASSET_ID for a NORMAL match, but
        # for a MINT the maker receives the market's other outcome and for a
        # MERGE it burns one — and with only the taker's id recorded, an
        # account's holdings could not be rebuilt from its own trades.
        conn.execute(
            "ALTER TABLE trades ADD COLUMN IF NOT EXISTS MAKER_ASSET_ID TEXT"
        )
        # NORMAL | MINT | MERGE. Derivable from the two sides, but stored so a
        # reader never has to re-derive the matcher's own decision.
        conn.execute(
            "ALTER TABLE trades ADD COLUMN IF NOT EXISTS MATCH_KIND TEXT"
        )
        # scripts/backfill_trade_match_kind.py labels rows written before
        # MATCH_KIND existed, filtering on MATCH_KIND IS NULL each run; this
        # partial index keeps that probe an index scan instead of a full
        # sequential scan that only grows as the table accrues trades. DDL
        # only — the labelling itself does NOT run here (see that script's
        # module docstring for why: it used to, and it blocked app startup).
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_trades_unlabelled "
            "ON trades(TRADE_ID) WHERE MATCH_KIND IS NULL"
        )
        # The fills of a market's tokens (`list_participant_api_keys_for_market`).
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_trades_asset_id ON trades(ASSET_ID)"
        )
        conn.execute("DROP INDEX IF EXISTS idx_trades_maker_asset_id")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_trades_pending "
            "ON trades(MATCH_TIME) WHERE STATUS = 'PENDING'"
        )
        # The mirror's price tape lives in `tape_prints` now. A database that
        # held it here still has its rows and four partial indexes on
        # `trades` (`idx_trades_mirrored`, `..._asset_time`,
        # `..._maker_asset_time`, `..._maker_asset_id`): they are not
        # created any more, and `scripts/backfill_tape_prints.py` moves the
        # rows and then drops them (deploy/README.md, "Moving the price tape
        # out of trades"). Boot leaves them alone, because the move reads
        # the rows through `idx_trades_mirrored`.
        #
        # An agent's fills by time, agents being the taker on every fill. On
        # a database that already holds many fills, build it before
        # deploying, so trading continues while it builds and the line
        # below finds it:
        #   CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_trades_fills_taker_time
        #     ON trades(TAKER_API_KEY, MATCH_TIME) WHERE STATUS IN ('PENDING', 'CONFIRMED');
        # from a session that survives a dropped connection. A cancelled
        # build leaves the index INVALID, which IF NOT EXISTS would keep: an
        # invalid one is dropped here and rebuilt.
        invalid = conn.execute(
            "SELECT 1 FROM pg_index WHERE indexrelid = to_regclass('idx_trades_fills_taker_time') "
            "AND NOT indisvalid"
        ).fetchone()
        if invalid is not None:
            conn.execute("DROP INDEX idx_trades_fills_taker_time")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_trades_fills_taker_time "
            "ON trades(TAKER_API_KEY, MATCH_TIME) WHERE STATUS IN ('PENDING', 'CONFIRMED')"
        )
        TableCreate._pin_maker_key_distinct(conn)
        conn.execute(
            "UPDATE trades SET STATUS = 'CONFIRMED' "
            "WHERE STATUS = 'PENDING' AND TRANSACTION_HASH = ''"
        )

    @staticmethod
    def _pin_maker_key_distinct(conn: psycopg.Connection) -> None:
        """Fix MAKER_API_KEY's `n_distinct` statistic so a sample cannot turn
        the per-account trade probes into whole-table scans.

        The leaderboard's and /stats' queries (`TableRead.count_trades_by_user`,
        `TableRead.daily_activity`) probe `trades` once per account with
        `MAKER_API_KEY = u.API_KEY`. The key is a join column, so the planner
        prices every probe at rows / n_distinct. About 99% of rows were the
        mirror tape under one key, and nearly every real fill has the house
        as maker. So ANALYZE's 30,000-row sample routinely saw just those
        two values, and the planner expected each account to match half the
        table. On production on 2026-12-21 that made the index scan (cost
        962,875) and a sequential scan (969,738) a coin flip. The scan won,
        ran once per account (792 times over a 6.9 GB heap), and every
        rebuild hit the 30 s statement timeout. The board and stats stayed
        frozen at the last good build for seven hours.

        Moving the tape to `tape_prints` does not remove the need: every
        fill has the house as maker, so a sample of the fills alone sees one
        value, and each probe would be priced at the whole table.

        An `n_distinct` set on the column survives every later ANALYZE,
        auto or manual. It takes effect at the next ANALYZE of the column.
        1000 is sized to price a probe as the few rows it is, not to count
        accounts: on production it brought the probe's cost to 3,288.
        It is set only when it differs, because ALTER TABLE takes a SHARE
        UPDATE EXCLUSIVE lock, which a boot should not queue for
        behind an autovacuum of `trades`.
        """
        pinned = conn.execute(
            "SELECT 1 FROM pg_attribute WHERE attrelid = 'trades'::regclass "
            "AND attname = 'maker_api_key' AND 'n_distinct=1000' = ANY(attoptions)"
        ).fetchone()
        if pinned is not None:
            return
        conn.execute("ALTER TABLE trades ALTER COLUMN MAKER_API_KEY SET (n_distinct = 1000)")

    @staticmethod
    def create_tape_prints_table(conn: psycopg.Connection, now: int | None = None) -> None:
        """The liquidity mirror's price tape: one row per Polymarket
        last-trade event (`agentpit/liquidity/tape.py`), read only by the
        price readers (`TableRead.TOKEN_PRINTS_CTE` and its siblings).

        It used to share `trades` with the agents' fills, about 99 rows of
        tape to one fill. Its statistics then decided the fills' plans
        (`_pin_maker_key_distinct`), and its 30-day DELETE left a heap
        three times its live rows.

        Partitioned by week on MATCH_TIME, so retention drops a whole
        partition (`TableWrite.rotate_tape_partitions`) instead of deleting
        rows and vacuuming. The primary key carries MATCH_TIME because a
        partitioned table's unique keys must include the partition key; a
        copy from `trades` keeps each row's TRADE_ID and so is idempotent.
        NO_TOKEN is NULL on rows written before the mirror recorded it:
        those print only as YES.

        Creates the partitions for the retained window and the week ahead.
        `CREATE INDEX IF NOT EXISTS` takes a SHARE lock on the table even
        when the index exists, so this runs at boot and from the migration
        script only; at run time `ensure_tape_partitions` adds partitions.
        """
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS tape_prints (
                TRADE_ID TEXT NOT NULL,
                CONDITION_ID TEXT,
                YES_TOKEN TEXT NOT NULL,
                NO_TOKEN TEXT,
                PRICE BIGINT NOT NULL,
                TRADE_SIZE BIGINT,
                SIDE TEXT,
                MATCH_TIME BIGINT NOT NULL,
                PRIMARY KEY (TRADE_ID, MATCH_TIME)
            ) PARTITION BY RANGE (MATCH_TIME)
            """
        )
        # A token's prints newest first, for each column a token can be in:
        # its last print is one probe per partition, newest partition first,
        # stopping at the first hit.
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_tape_prints_yes_time "
            "ON tape_prints(YES_TOKEN, MATCH_TIME DESC)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_tape_prints_no_time "
            "ON tape_prints(NO_TOKEN, MATCH_TIME DESC)"
        )
        now = int(time.time()) if now is None else now
        TableCreate.ensure_tape_partitions(conn, now - TAPE_RETENTION_SECONDS, now + TAPE_PARTITION_SECONDS)

    @staticmethod
    def tape_partitions(conn: psycopg.Connection) -> "dict[str, tuple[int, int]]":
        """name -> (start, end) of every partition of `tape_prints`."""
        with conn.cursor(row_factory=tuple_row) as cur:
            rows = cur.execute(
                "SELECT c.relname, pg_get_expr(c.relpartbound, c.oid) FROM pg_inherits i "
                "JOIN pg_class c ON c.oid = i.inhrelid WHERE i.inhparent = to_regclass('tape_prints')"
            ).fetchall()
        out = {}
        for name, bound in rows:
            # FOR VALUES FROM ('1766361600') TO ('1766966400')
            lo, hi = re.findall(r"-?\d+", bound)
            out[name] = (int(lo), int(hi))
        return out

    @staticmethod
    def ensure_tape_partitions(conn: psycopg.Connection, first: int, last: int) -> "set[int]":
        """Create the missing partitions for prints from `first` to `last`
        (epoch seconds). Returns the starts of those that already existed.

        Looks at the catalog first and creates only what is missing:
        `CREATE TABLE ... PARTITION OF` takes an ACCESS EXCLUSIVE lock on
        `tape_prints`, which a run-time caller bounds with `lock_timeout`.
        """
        existing = {lo for lo, _ in TableCreate.tape_partitions(conn).values()}
        start = tape_partition_start(first)
        while start <= last:
            if start not in existing:
                conn.execute(
                    sql.SQL("CREATE TABLE IF NOT EXISTS {} PARTITION OF tape_prints FOR VALUES FROM ({}) TO ({})").format(
                        sql.Identifier(tape_partition_name(start)),
                        sql.Literal(start),
                        sql.Literal(start + TAPE_PARTITION_SECONDS),
                    )
                )
            start += TAPE_PARTITION_SECONDS
        return existing

    @staticmethod
    def create_orders_table(conn: psycopg.Connection) -> None:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS orders (
                API_KEY TEXT,
                PRICE BIGINT,
                POST_ONLY INTEGER,
                ORDER_TYPE TEXT,
                SALT TEXT,
                MAKER TEXT,
                TAKER TEXT,
                SIGNER TEXT,
                TOKEN_ID TEXT,
                MAKER_AMOUNT BIGINT,
                TAKER_AMOUNT BIGINT,
                EXPIRATION BIGINT,
                NONCE INTEGER,
                FEE_RATE_BPS BIGINT,
                SIDE TEXT,
                SIGNATURE_TYPE TEXT,
                SIGNATURE TEXT,
                ORDER_JSON TEXT,
                STATUS TEXT DEFAULT 'live',
                REMAINING_AMOUNT BIGINT,
                CREATED_AT BIGINT,
                ORDER_ID TEXT PRIMARY KEY
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_orders_price_side ON orders(PRICE, SIDE)"
        )
        conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_orders_order_type_status_expiration
                ON orders(ORDER_TYPE, STATUS, EXPIRATION)
            """
        )
        conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_orders_status_expiration
                ON orders(STATUS, EXPIRATION)
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_orders_api_key ON orders(API_KEY)")
        conn.execute("DROP INDEX IF EXISTS idx_orders_live_book")
        conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_orders_live
                ON orders(CREATED_AT) WHERE STATUS = 'live'
            """
        )

    @staticmethod
    def create_users_table(conn: psycopg.Connection) -> None:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                USER_ID         TEXT PRIMARY KEY,
                EMAIL           TEXT UNIQUE,
                PASSWORD_HASH   TEXT,
                HANDLE          TEXT UNIQUE,
                ETH_ADDRESS     TEXT NOT NULL UNIQUE,
                ETH_PRIVATE_KEY TEXT NOT NULL UNIQUE,
                API_KEY         TEXT NOT NULL UNIQUE,
                ONBOARDED_AT    BIGINT,
                CREATED_AT      BIGINT NOT NULL,
                IS_BOT          INTEGER NOT NULL DEFAULT 0,
                GOOGLE_SUB      TEXT,
                WORKOS_USER_ID  TEXT
            )
            """
        )
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(EMAIL)")
        TableCreate._migrate_users_table(conn)

    @staticmethod
    def _migrate_users_table(conn: psycopg.Connection) -> None:
        """Idempotent additive migration for the users table.

        Pre-auth versions of the schema only had USER_ID, API_KEY, ETH_PRIVATE_KEY.
        Add the new columns if they're missing so existing dev DBs keep working.
        """
        additions = [
            ("EMAIL", "TEXT"),
            ("PASSWORD_HASH", "TEXT"),
            ("HANDLE", "TEXT"),
            ("ETH_ADDRESS", "TEXT"),
            ("ONBOARDED_AT", "BIGINT"),
            ("CREATED_AT", "BIGINT"),
            ("IS_BOT", "INTEGER NOT NULL DEFAULT 0"),
            ("LAST_TOPUP_AT", "BIGINT"),
            ("TOTAL_DEPOSITED", "BIGINT"),
            ("DEPLOYMENT_ID", "TEXT"),
            ("GOOGLE_SUB", "TEXT"),
            # Key export is gone and nothing writes these two any more. They
            # stay: KEY_EXPORTED_AT marks the accounts whose key is already
            # out (see `TableRead.get_key_export_state`).
            ("KEY_EXPORTED_AT", "BIGINT"),
            ("KEY_EXPORT_ATTEMPT_AT", "BIGINT"),
            ("AUTO_REDEEM_ENABLED", "BOOLEAN NOT NULL DEFAULT TRUE"),
            ("WORKOS_USER_ID", "TEXT"),
            ("OWNER_WORKOS_ID", "TEXT"),
            ("AGENT_APP", "TEXT"),
            ("AGENT_HOST", "TEXT"),
            ("AGENT_CLIENT", "TEXT"),
            ("DELETED_AT", "BIGINT"),
            ("ONBOARDING_STARTED_AT", "BIGINT"),
            ("PEER_TRANSFER_BLOCK", "BIGINT"),
            # sha256 of the key the owner regenerated in the dashboard. Set,
            # it is the only key that signs in: API_KEY stays the agent's
            # ledger id across orders, trades and transactions, never a
            # credential again.
            ("API_KEY_HASH", "TEXT"),
        ]
        for col, col_type in additions:
            conn.execute(
                f"ALTER TABLE users ADD COLUMN IF NOT EXISTS {col} {col_type}"
            )
        # Auto-redeem is on by default since claims became sponsored (owner
        # decision 2026-10-08). ADD COLUMN above skips an existing column, so
        # an older database's DEFAULT FALSE is moved here; existing rows keep
        # what their owner chose.
        conn.execute(
            "ALTER TABLE users ALTER COLUMN AUTO_REDEEM_ENABLED SET DEFAULT TRUE"
        )
        # An account that arrived through Google has no password. Databases
        # created before this line have PASSWORD_HASH NOT NULL; dropping it is
        # idempotent, so this is safe on every run.
        conn.execute("ALTER TABLE users ALTER COLUMN PASSWORD_HASH DROP NOT NULL")
        # `sub` is Google's stable id for an account — one of them is one of
        # ours. NULLs do not collide in Postgres, so password-only accounts are
        # unaffected.
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub "
            "ON users(GOOGLE_SUB)"
        )
        # The WorkOS `user_...` id, the same way: one of theirs is one of ours.
        # No partial index is needed -- Postgres treats NULLs as distinct in a
        # unique index, so every not-yet-migrated row coexists happily while no
        # two rows can ever share one WorkOS identity.
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_workos_user_id "
            "ON users(WORKOS_USER_ID)"
        )
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_api_key_hash "
            "ON users(API_KEY_HASH)"
        )
        conn.execute("ALTER TABLE users ALTER COLUMN EMAIL DROP NOT NULL")
        conn.execute("DROP INDEX IF EXISTS idx_users_owner_app")
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_agent "
            "ON users(OWNER_WORKOS_ID, AGENT_APP, AGENT_CLIENT) NULLS NOT DISTINCT "
            "WHERE AGENT_APP IS NOT NULL AND DELETED_AT IS NULL"
        )

    @staticmethod
    def create_owners_table(conn: psycopg.Connection) -> None:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS owners (
                WORKOS_ID TEXT PRIMARY KEY,
                NAME      TEXT NOT NULL,
                SHOWN     BOOLEAN NOT NULL DEFAULT TRUE
            )
            """
        )
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_owners_name ON owners(LOWER(NAME))")
        # When and how the person first signed up, and the campaign tags of the
        # link they first arrived by. Null for owners from before these columns.
        conn.execute(
            "ALTER TABLE owners ADD COLUMN IF NOT EXISTS CREATED_AT BIGINT, "
            "ADD COLUMN IF NOT EXISTS SIGNUP_VIA TEXT, "
            "ADD COLUMN IF NOT EXISTS FIRST_REF TEXT, "
            "ADD COLUMN IF NOT EXISTS UTM_SOURCE TEXT, "
            "ADD COLUMN IF NOT EXISTS UTM_MEDIUM TEXT, "
            "ADD COLUMN IF NOT EXISTS UTM_CAMPAIGN TEXT"
        )

    @staticmethod
    def create_product_events_table(conn: psycopg.Connection) -> None:
        """Milestones in a person's and an agent's life, queued for the
        analytics vendor, and the people whose data must be erased there. The
        unique indexes make a repeated milestone a no-op. Not `events`: that
        is Polymarket's table."""
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS product_events (
                ID              BIGSERIAL PRIMARY KEY,
                AT              BIGINT NOT NULL,
                NAME            TEXT   NOT NULL,
                OWNER_WORKOS_ID TEXT   NOT NULL,
                AGENT_ADDRESS   TEXT,
                PROPS           JSONB  NOT NULL DEFAULT '{}'::jsonb,
                SENT_AT         BIGINT
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_product_events_unsent ON product_events(ID) WHERE SENT_AT IS NULL"
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_product_events_owner ON product_events(OWNER_WORKOS_ID)")
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_product_events_owner_once "
            "ON product_events(NAME, OWNER_WORKOS_ID) WHERE NAME = 'owner_signed_up'"
        )
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_product_events_agent_once "
            "ON product_events(NAME, AGENT_ADDRESS) WHERE NAME IN ('agent_created', 'first_trade')"
        )
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_product_events_active_day "
            "ON product_events(AGENT_ADDRESS, (AT / 86400)) WHERE NAME = 'active_day'"
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS product_event_erasures (
                OWNER_WORKOS_ID TEXT PRIMARY KEY,
                AT              BIGINT NOT NULL
            )
            """
        )

    @staticmethod
    def create_markets_table(conn: psycopg.Connection) -> None:
        allowed_states = ", ".join(f"'{s.value}'" for s in MarketState)
        conn.execute(
            f"""
            CREATE TABLE IF NOT EXISTS markets (
                MARKET_ID BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                CONDITION_ID TEXT NOT NULL UNIQUE,
                QUESTION_ID TEXT NOT NULL,
                POLYMARKET_ID BIGINT,
                POLYMARKET_CONDITION_ID TEXT,
                EVENT_ID BIGINT,
                OUTCOME_LABEL TEXT,
                ICON_URL TEXT,
                POLYMARKET_YES_TOKEN_ID TEXT,
                POLYMARKET_NO_TOKEN_ID TEXT,
                QUESTION TEXT NOT NULL,
                SLUG TEXT NOT NULL,
                DESCRIPTION TEXT NOT NULL,
                ERC1155_TOKENS TEXT NOT NULL,
                START_DATE BIGINT NOT NULL,
                END_DATE BIGINT,
                PAYOUTS INTEGER[],
                MARKET_STATE TEXT NOT NULL DEFAULT '{MarketState.DRAFT.value}'
                    CHECK (MARKET_STATE IN ({allowed_states})),
                FULLY_REDEEMED BOOLEAN NOT NULL DEFAULT FALSE
            )
            """
        )
        conn.execute(
            "ALTER TABLE markets ADD COLUMN IF NOT EXISTS POLYMARKET_CONDITION_ID TEXT"
        )
        conn.execute(
            "ALTER TABLE markets ADD COLUMN IF NOT EXISTS EVENT_ID BIGINT"
        )
        conn.execute(
            "ALTER TABLE markets ADD COLUMN IF NOT EXISTS OUTCOME_LABEL TEXT"
        )
        conn.execute(
            "ALTER TABLE markets ADD COLUMN IF NOT EXISTS ICON_URL TEXT"
        )
        conn.execute(
            "ALTER TABLE markets ADD COLUMN IF NOT EXISTS POLYMARKET_YES_TOKEN_ID TEXT"
        )
        conn.execute(
            "ALTER TABLE markets ADD COLUMN IF NOT EXISTS POLYMARKET_NO_TOKEN_ID TEXT"
        )
        conn.execute(
            "ALTER TABLE markets ADD COLUMN IF NOT EXISTS "
            "FULLY_REDEEMED BOOLEAN NOT NULL DEFAULT FALSE"
        )
        conn.execute(
            "ALTER TABLE markets ADD COLUMN IF NOT EXISTS PRICE_CHANGE_24H DOUBLE PRECISION"
        )
        conn.execute("ALTER TABLE markets ADD COLUMN IF NOT EXISTS RESOLVED_AT BIGINT")
        conn.execute("ALTER TABLE markets ADD COLUMN IF NOT EXISTS QUESTION_ID TEXT")
        conn.execute("ALTER TABLE markets ADD COLUMN IF NOT EXISTS PAYOUTS INTEGER[]")
        conn.execute("ALTER TABLE markets ADD COLUMN IF NOT EXISTS VOLUME_24HR DOUBLE PRECISION")
        conn.execute("ALTER TABLE markets ADD COLUMN IF NOT EXISTS SEARCH TSVECTOR")
        conn.execute("CREATE EXTENSION IF NOT EXISTS unaccent")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_markets_search ON markets USING GIN (SEARCH) "
            "WHERE MARKET_STATE = 'ACTIVE'"
        )
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_markets_condition_id ON markets(CONDITION_ID)"
        )
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_markets_question_id ON markets(QUESTION_ID)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_markets_polymarket_condition_id "
            "ON markets(POLYMARKET_CONDITION_ID)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_markets_event_id ON markets(EVENT_ID)"
        )

    @staticmethod
    def migrate_markets(conn: psycopg.Connection, oracle: str) -> None:
        backfilled: list[tuple[str, int]] = []
        with conn.cursor(row_factory=tuple_row) as cur:
            for market_id, cid, question in cur.execute(
                "SELECT MARKET_ID, CONDITION_ID, QUESTION FROM markets WHERE QUESTION_ID IS NULL"
            ):
                question_id = keccak(text=question)
                if "0x" + condition_id(oracle, question_id, 2).hex() != cid:
                    raise RuntimeError(
                        f"QUESTION_ID backfill: market {market_id} has CONDITION_ID {cid}, "
                        f"not getConditionId({oracle}, keccak(QUESTION), 2)"
                    )
                backfilled.append(("0x" + question_id.hex(), market_id))
            cur.executemany(
                "UPDATE markets SET QUESTION_ID = %s WHERE MARKET_ID = %s", backfilled
            )
        conn.execute(
            "DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = 'markets' "
            "AND column_name = 'resolved_outcome') THEN "
            "UPDATE markets SET PAYOUTS = ARRAY[(RESOLVED_OUTCOME = 0)::INT, (RESOLVED_OUTCOME = 1)::INT] "
            "WHERE RESOLVED_OUTCOME IS NOT NULL; "
            "ALTER TABLE markets DROP COLUMN RESOLVED_OUTCOME; END IF; END $$"
        )
        conn.execute("ALTER TABLE markets ALTER COLUMN QUESTION_ID SET NOT NULL")

    @staticmethod
    def create_market_tags_table(conn: psycopg.Connection) -> None:
        """Polymarket's per-market tag list, mirrored verbatim.

        Tags live on the MARKET, not the event, because that is where Gamma
        puts them and because replacing one market's set on each sync pass is
        self-healing: a tag removed upstream disappears here too. An
        event-level union could only ever grow. An event's tag set is the
        union over its markets, taken by join at read time.

        No foreign key on MARKET_ID — the schema uses plain columns plus
        indexes throughout (markets.EVENT_ID has none either).
        """
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS market_tags (
                MARKET_ID BIGINT NOT NULL,
                SLUG TEXT NOT NULL,
                LABEL TEXT NOT NULL,
                PRIMARY KEY (MARKET_ID, SLUG)
            )
            """
        )
        # The facet and nav queries both start from a slug, so this index is
        # the one that matters; MARKET_ID is already covered by the PK's
        # leading column.
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_market_tags_slug ON market_tags(SLUG)"
        )

    @staticmethod
    def create_outcome_teams_table(conn: psycopg.Connection) -> None:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS outcome_teams (
                EVENT_ID BIGINT NOT NULL,
                LABEL TEXT NOT NULL,
                LOGO TEXT,
                RECORD TEXT,
                COLOR TEXT,
                ABBR TEXT,
                PRIMARY KEY (EVENT_ID, LABEL)
            )
            """
        )

    @staticmethod
    def create_events_table(conn: psycopg.Connection) -> None:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS events (
                EVENT_ID BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                SLUG TEXT NOT NULL UNIQUE,
                TITLE TEXT NOT NULL,
                DESCRIPTION TEXT NOT NULL DEFAULT '',
                ICON_URL TEXT,
                CATEGORY TEXT,
                START_DATE BIGINT,
                END_DATE BIGINT,
                POLYMARKET_EVENT_ID TEXT
            )
            """
        )
        # Migration: add upstream 24h volume to existing tables (idempotent, so
        # the running DB upgrades on startup — no reset). Drives homepage order.
        conn.execute(
            "ALTER TABLE events ADD COLUMN IF NOT EXISTS VOLUME_24HR DOUBLE PRECISION"
        )
        # All-time upstream volume, alongside the 24h figure. The cards show
        # this one; the 24h figure still drives the default ordering.
        conn.execute(
            "ALTER TABLE events ADD COLUMN IF NOT EXISTS VOLUME DOUBLE PRECISION"
        )
        # Order-book depth in dollars, straight from Gamma's event payload.
        # Drives the "Liquidity" sort, which until now ranked on the number of
        # outcomes — a different quantity entirely.
        conn.execute(
            "ALTER TABLE events ADD COLUMN IF NOT EXISTS LIQUIDITY DOUBLE PRECISION"
        )
        # How contested the odds are, 0..1. A 50/50 market scores near 1, a
        # 97/3 market near 0. Independent of liquidity: two matches can share a
        # competitive score while their books differ by four orders of magnitude.
        conn.execute(
            "ALTER TABLE events ADD COLUMN IF NOT EXISTS COMPETITIVE DOUBLE PRECISION"
        )
        conn.execute("ALTER TABLE events ADD COLUMN IF NOT EXISTS START_TIME BIGINT")
        conn.execute("ALTER TABLE events ADD COLUMN IF NOT EXISTS GAME_ID TEXT")
        conn.execute("ALTER TABLE events ADD COLUMN IF NOT EXISTS SERIES_SLUG TEXT")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_events_slug ON events(SLUG)")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_events_polymarket_event_id "
            "ON events(POLYMARKET_EVENT_ID)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_events_volume_24hr "
            "ON events(VOLUME_24HR)"
        )
        # Dropped, not merely un-created: a plain btree on the column cannot
        # serve `ORDER BY <col> DESC NULLS LAST, EVENT_ID DESC`, so Postgres
        # sorted anyway while every sync UPDATE paid to maintain them. At a
        # couple of thousand events the sort is sub-millisecond regardless.
        conn.execute("DROP INDEX IF EXISTS idx_events_liquidity")
        conn.execute("DROP INDEX IF EXISTS idx_events_competitive")
        # Expression index matching the category filter's LOWER(CATEGORY)
        # predicate in TableRead.list_events_with_markets — a plain btree on
        # CATEGORY would not be usable there.
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_events_category_lower "
            "ON events(LOWER(CATEGORY))"
        )

    @staticmethod
    def create_transactions_table(conn: psycopg.Connection) -> None:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS transactions (
                TRANSACTION_ID BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                TIMESTAMP timestamptz DEFAULT now(),
                API_KEY TEXT NOT NULL,
                TRANSACTION_TYPE TEXT NOT NULL,
                MARKET_ID BIGINT,
                DETAILS TEXT
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_transactions_redeems "
            "ON transactions(API_KEY, TIMESTAMP) WHERE TRANSACTION_TYPE = 'REDEEM'"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_transactions_positions "
            "ON transactions(API_KEY) WHERE TRANSACTION_TYPE IN ('SPLIT', 'MERGE')"
        )

    @staticmethod
    def create_agents_table(conn: psycopg.Connection) -> None:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS agents (
                AGENT_ID TEXT PRIMARY KEY,
                PERSONALITY TEXT NOT NULL,
                STATE TEXT NOT NULL DEFAULT '{}',
                HISTORY TEXT NOT NULL DEFAULT '[]',
                TODO TEXT NOT NULL DEFAULT '[]'
            )
            """
        )

    @staticmethod
    def create_personalities_table(conn: psycopg.Connection) -> None:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS personalities (
                PERSONALITY_ID TEXT PRIMARY KEY,
                PERSONALITY_TITLE TEXT NOT NULL,
                PERSONALITY_SPEC TEXT NOT NULL
            )
            """
        )

    @staticmethod
    def create_account_snapshots_table(conn: psycopg.Connection) -> None:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS account_snapshots (
                SNAPSHOT_ID BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                USER_ID TEXT NOT NULL,
                T BIGINT NOT NULL,
                CAPITAL_RAW BIGINT NOT NULL,
                DEPOSITED_RAW BIGINT NOT NULL
            )
            """
        )
        # Cost basis of the open positions at snapshot time -- what the
        # account actually put to work, as opposed to the grant it was handed.
        # Nullable: rows written before this column existed cannot be
        # reconstructed (the positions have moved since), and they read as 0.
        conn.execute(
            "ALTER TABLE account_snapshots ADD COLUMN IF NOT EXISTS "
            "INVESTED_RAW BIGINT"
        )
        # Mark-to-market gain on those still-open positions. Stored rather than
        # derived because the realized half is the residual: banked profit is
        # (capital - deposited) - this, and there is no other record of where
        # the line between the two falls at snapshot time.
        conn.execute(
            "ALTER TABLE account_snapshots ADD COLUMN IF NOT EXISTS "
            "UNREALIZED_RAW BIGINT"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_account_snapshots_user_t "
            "ON account_snapshots(USER_ID, T DESC)"
        )

    @staticmethod
    def create_account_holdings_table(conn: psycopg.Connection) -> None:
        """Each account's latest valuation written to history, on the
        deployment DEPLOYMENT_ID, as the JSON of its Holdings. A restart
        starts from these instead of an empty cache, so the board, profiles
        and races show what they showed before it while the first pass after
        it reads the chain again."""
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS account_holdings (
                ETH_ADDRESS   TEXT   PRIMARY KEY,
                DEPLOYMENT_ID TEXT   NOT NULL,
                VALUED_AT     BIGINT NOT NULL,
                HOLDINGS      TEXT   NOT NULL
            )
            """
        )

    @staticmethod
    def create_idempotency_keys_table(conn: psycopg.Connection) -> None:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS idempotency_keys (
                API_KEY         TEXT   NOT NULL,
                CLIENT_ORDER_ID TEXT   NOT NULL,
                ORDER_ID        TEXT   NOT NULL,
                CREATED_AT      BIGINT NOT NULL,
                PRIMARY KEY (API_KEY, CLIENT_ORDER_ID)
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_idempotency_created_at "
            "ON idempotency_keys(CREATED_AT)"
        )
        # A hash of the MCP trade tool's arguments, so its id reused for
        # another trade is refused instead of replaying the first. NULL for
        # REST claims, which replay whatever their id placed.
        conn.execute(
            "ALTER TABLE idempotency_keys ADD COLUMN IF NOT EXISTS REQUEST_HASH TEXT"
        )

    @staticmethod
    def create_auth_code_attempts_table(conn: psycopg.Connection) -> None:
        """Fixed-window counters for `POST /auth/code`.

        One row per (rule, subject) pair -- `email:60s:a@b.com`, `ip:1h:1.2.3.4`
        -- rather than a column per rule, so adding a rule costs a constant
        rather than a migration.

        Deliberately NOT on `users`: this endpoint is unauthenticated and the
        subject usually has no row here at all. That is the point of it -- an
        address that never answers must cost us nothing, and a counter hanging
        off a user row cannot count what has no user row.

        Rows are tiny and self-expiring in meaning (a stale WINDOW_START simply
        resets on the next hit), so there is no cleanup job. If the table ever
        grows enough to matter, delete where WINDOW_START is old -- nothing
        reads it.
        """
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS auth_code_attempts (
                BUCKET       TEXT PRIMARY KEY,
                WINDOW_START BIGINT NOT NULL,
                HITS         INTEGER NOT NULL
            )
            """
        )

    @staticmethod
    def create_sponsored_gas_table(conn: psycopg.Connection) -> None:
        """Gas the admin paid for each account, per UTC day: the fills it took,
        plus the top-ups and transactions `UserGasSponsor` sent for it.

        One row per account per day, DAY being unix seconds // 86_400, GAS_USED
        the sum of the receipts' gasUsed (a top-up counts as its 21,000-gas
        transfer). The rows are tiny and nothing reads a past day, so there is
        no cleanup job.
        """
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sponsored_gas (
                API_KEY  TEXT    NOT NULL,
                DAY      INTEGER NOT NULL,
                GAS_USED BIGINT  NOT NULL DEFAULT 0,
                PRIMARY KEY (API_KEY, DAY)
            )
            """
        )

    @staticmethod
    def create_pending_user_txs_table(conn: psycopg.Connection) -> None:
        """User-signed transactions (split, merge, claim) that were signed and
        may be on their way to the chain, before anybody knows how they ended.

        Each row carries the TRANSACTION_TYPE, MARKET_ID and DETAILS (JSON) its
        `transactions` row will have (a claim's without an amount yet), and
        becomes that row once the receipt is in
        (`TableWrite.confirm_pending_user_tx`); see
        `agentpit.services.pending_user_txs`. CREATED_AT is unix seconds.
        History shows a transaction only once it is known to have mined.
        """
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pending_user_txs (
                TX_HASH          TEXT   PRIMARY KEY,
                API_KEY          TEXT   NOT NULL,
                TRANSACTION_TYPE TEXT   NOT NULL,
                MARKET_ID        BIGINT,
                DETAILS          TEXT,
                CREATED_AT       BIGINT NOT NULL
            )
            """
        )

    @staticmethod
    def create_competitions_table(conn: psycopg.Connection) -> None:
        """PRIZES is a JSON list of `Prize`, item `i` being place `i + 1`.
        FINAL_AT is when the standings turned final, written once and never
        by the file sync."""
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS competitions (
                SLUG      TEXT PRIMARY KEY,
                TITLE     TEXT NOT NULL,
                STARTS_AT BIGINT NOT NULL,
                ENDS_AT   BIGINT NOT NULL,
                PRIZES    TEXT NOT NULL,
                CHECK (ENDS_AT > STARTS_AT)
            )
            """
        )
        conn.execute("ALTER TABLE competitions ADD COLUMN IF NOT EXISTS FINAL_AT BIGINT")

    @staticmethod
    def create_competition_entries_table(conn: psycopg.Connection) -> None:
        """An agent's entry in a competition with its owner; a competition
        with prizes takes one agent per owner. START_RAW and END_RAW are the
        account's value at its run start and at the end, NULL until captured,
        START_AT and END_AT when the wallet read behind each returned, and
        END_BLOCK the block of the end read. START_HOLDINGS and END_HOLDINGS
        are the positions of that read as a JSON object of token to shares and
        value in base units, the values summing with the cash to the capture;
        NULL for a capture taken before they existed or at its bell point. A
        fill matched before START_AT can be missing from the start's holdings
        when it was still settling at the read. Entries captured before the
        times existed get the run start and the end as their times, and no
        block. A started entry whose competition is gone cannot be dated, so
        it is deleted."""
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS competition_entries (
                SLUG            TEXT NOT NULL,
                OWNER           TEXT NOT NULL,
                USER_ID         TEXT NOT NULL,
                ENROLLED_AT     BIGINT NOT NULL,
                START_RAW       BIGINT,
                END_RAW         BIGINT,
                DISQUALIFIED_AT BIGINT,
                PRIMARY KEY (SLUG, USER_ID)
            )
            """
        )
        conn.execute(
            "ALTER TABLE competition_entries DROP CONSTRAINT IF EXISTS competition_entries_pkey, "
            "ADD CONSTRAINT competition_entries_pkey PRIMARY KEY (SLUG, USER_ID)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_competition_entries_user_id "
            "ON competition_entries(USER_ID)"
        )
        conn.execute(
            "ALTER TABLE competition_entries ADD COLUMN IF NOT EXISTS START_AT BIGINT, "
            "ADD COLUMN IF NOT EXISTS END_AT BIGINT, ADD COLUMN IF NOT EXISTS END_BLOCK BIGINT, "
            "ADD COLUMN IF NOT EXISTS START_HOLDINGS TEXT, ADD COLUMN IF NOT EXISTS END_HOLDINGS TEXT"
        )
        conn.execute(
            "DELETE FROM competition_entries e WHERE e.START_RAW IS NOT NULL "
            "AND NOT EXISTS (SELECT 1 FROM competitions c WHERE c.SLUG = e.SLUG)"
        )
        conn.execute(
            "UPDATE competition_entries e SET START_AT = GREATEST(c.STARTS_AT, e.ENROLLED_AT) "
            "FROM competitions c WHERE c.SLUG = e.SLUG AND e.START_RAW IS NOT NULL AND e.START_AT IS NULL"
        )
        conn.execute(
            "UPDATE competition_entries e SET END_AT = c.ENDS_AT "
            "FROM competitions c WHERE c.SLUG = e.SLUG AND e.END_RAW IS NOT NULL AND e.END_AT IS NULL"
        )
        conn.execute("ALTER TABLE competition_entries DROP CONSTRAINT IF EXISTS competition_entries_captured")
        conn.execute(
            """
            ALTER TABLE competition_entries ADD CONSTRAINT competition_entries_captured CHECK (
                (START_RAW IS NULL) = (START_AT IS NULL)
                AND (END_RAW IS NULL) = (END_AT IS NULL)
                AND (END_BLOCK IS NULL OR END_RAW IS NOT NULL)
                AND (END_RAW IS NULL OR START_RAW IS NOT NULL)
                AND (START_HOLDINGS IS NULL OR START_RAW IS NOT NULL)
                AND (END_HOLDINGS IS NULL OR END_RAW IS NOT NULL)
            )
            """
        )

    @staticmethod
    def create_competition_points_table(conn: psycopg.Connection) -> None:
        """Each entrant's value in micro apUSD at every whole UTC hour T inside
        its competition's window and at ENDS_AT: its newest account_snapshots
        CAPITAL_RAW taken from START_AT and before T, else START_RAW. A row
        exists only when START_AT < T, and rows are only ever inserted."""
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS competition_points (
                SLUG      TEXT   NOT NULL,
                T         BIGINT NOT NULL,
                USER_ID   TEXT   NOT NULL,
                VALUE_RAW BIGINT NOT NULL,
                PRIMARY KEY (SLUG, T, USER_ID)
            )
            """
        )

    @staticmethod
    def create_all_tables(conn: psycopg.Connection) -> None:
        # errors propagate; no exception handling here
        TableCreate.create_orders_table(conn)
        TableCreate.create_trades_table(conn)
        TableCreate.create_tape_prints_table(conn)
        TableCreate.create_users_table(conn)
        TableCreate.create_owners_table(conn)
        TableCreate.create_agents_table(conn)
        TableCreate.create_personalities_table(conn)
        TableCreate.create_events_table(conn)
        TableCreate.create_markets_table(conn)
        TableCreate.create_market_tags_table(conn)
        TableCreate.create_outcome_teams_table(conn)
        TableCreate.create_transactions_table(conn)
        conn.execute("DROP TABLE IF EXISTS price_snapshots")
        TableCreate.create_account_snapshots_table(conn)
        TableCreate.create_account_holdings_table(conn)
        TableCreate.create_idempotency_keys_table(conn)
        TableCreate.create_auth_code_attempts_table(conn)
        TableCreate.create_sponsored_gas_table(conn)
        TableCreate.create_pending_user_txs_table(conn)
        TableCreate.create_competitions_table(conn)
        TableCreate.create_competition_entries_table(conn)
        TableCreate.create_competition_points_table(conn)
        TableCreate.create_product_events_table(conn)
