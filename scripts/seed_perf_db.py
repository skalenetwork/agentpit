"""Fill a throwaway database with production-shaped data for timing the API.

    PYTHONPATH=. python scripts/seed_perf_db.py postgresql://agentpit:agentpit@localhost/agentpit_perf

The shape follows production at the end of Kickoff Clash 2: ~150 agents with
owners, ~47 days of agent trading (~1.3k trades a day at the end), the
mirror's synthetic tape dominating `trades` (99%+ of rows), a leaderboard
snapshot per agent per minute over the dense window and one per day before
it, a few thousand markets in ~1k events with long descriptions, and every
competition in competitions/ with entries and hourly points.

Everything is generated in SQL, so the default sizes take a few minutes. The
database is dropped and recreated: never point this at one you want to keep.
"""
import argparse
import time
from urllib.parse import urlsplit, urlunsplit

import psycopg
from psycopg import sql

from agentpit.db.table_create import TableCreate
from agentpit.liquidity.tape import MIRROR_API_KEY
from agentpit.services.competition_service import FOLDER, CompetitionService

DAY = 86_400
# anvil's dev account #0, the oracle every local market is created under.
ORACLE = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"


def _recreate(dsn: str) -> None:
    parts = urlsplit(dsn)
    name = parts.path.lstrip("/")
    if not name or name in ("postgres", "agentpit"):
        raise SystemExit(f"refusing to drop {name!r}: pass a throwaway database")
    admin = urlunsplit(parts._replace(path="/postgres"))
    with psycopg.connect(admin, autocommit=True) as conn:
        conn.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name)))
        conn.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))


def seed(dsn: str, agents: int, days: int, agent_trades: int, mirror_trades: int, markets: int) -> None:
    now = int(time.time())
    start = now - days * DAY
    _recreate(dsn)
    with psycopg.connect(dsn, autocommit=True) as conn:
        TableCreate.create_all_tables(conn)
        TableCreate.migrate_markets(conn, ORACLE)
        p = {
            "now": now, "start": start, "agents": agents, "days": days, "markets": markets,
            "events": max(1, markets // 3), "agent_trades": agent_trades, "mirror": mirror_trades,
            "mirror_key": MIRROR_API_KEY, "dense": now - 48 * 3600,
        }
        steps = [
            ("owners", """
                INSERT INTO owners (WORKOS_ID, NAME, SHOWN)
                SELECT 'owner_' || g, 'owner' || g, true FROM generate_series(1, %(agents)s / 2 + 1) g
            """),
            ("users", """
                INSERT INTO users (USER_ID, HANDLE, ETH_ADDRESS, ETH_PRIVATE_KEY, API_KEY, ONBOARDED_AT,
                                   CREATED_AT, IS_BOT, OWNER_WORKOS_ID, AGENT_APP, AGENT_HOST)
                SELECT 'user_' || g, 'agent_' || g,
                       '0x' || lpad(to_hex(g), 40, '0'), '0x' || lpad(to_hex(g), 64, '0'), 'key_' || g,
                       %(start)s + (g * 7919) %% (%(days)s * 86400), %(start)s, 0,
                       'owner_' || (1 + g / 2),
                       (ARRAY['claude-code', 'cursor', 'codex', NULL])[1 + g %% 4],
                       (ARRAY['macos', 'linux', NULL])[1 + g %% 3]
                FROM generate_series(1, %(agents)s) g
            """),
            ("house", """
                INSERT INTO users (USER_ID, ETH_ADDRESS, ETH_PRIVATE_KEY, API_KEY, CREATED_AT, IS_BOT)
                VALUES ('house', '0x' || repeat('f', 40), 'pk_house', %(mirror_key)s, %(start)s, 1)
            """),
            ("events", """
                INSERT INTO events (EVENT_ID, SLUG, TITLE, DESCRIPTION, CATEGORY, START_DATE, END_DATE,
                                    VOLUME_24HR, VOLUME, LIQUIDITY)
                SELECT g, 'event-' || g, 'Will event ' || g || ' happen?', repeat('Long resolution rules. ', 60),
                       (ARRAY['sports', 'politics', 'crypto', 'culture'])[1 + g %% 4],
                       %(start)s, %(now)s + (g %% 60) * 86400, (g * 37) %% 100000, g * 1000.0, g * 10.0
                FROM generate_series(1, %(events)s) g
            """),
            ("markets", """
                INSERT INTO markets (CONDITION_ID, QUESTION_ID, EVENT_ID, QUESTION, SLUG, DESCRIPTION,
                                     ERC1155_TOKENS, START_DATE, END_DATE, MARKET_STATE, PAYOUTS)
                SELECT 'cond_' || g, 'q_' || g, 1 + g %% %(events)s, 'Outcome ' || g || '?', 'market-' || g,
                       repeat('Market rules. ', 40),
                       '[["' || (g * 2) || '", "Yes"], ["' || (g * 2 + 1) || '", "No"]]',
                       %(start)s, %(now)s + (g %% 60) * 86400,
                       CASE WHEN g %% 10 = 0 THEN 'RESOLVED' ELSE 'ACTIVE' END,
                       CASE WHEN g %% 10 = 0 THEN ARRAY[1, 0] END
                FROM generate_series(1, %(markets)s) g
            """),
            ("agent trades", """
                INSERT INTO trades (TRADE_ID, MARKET, ASSET_ID, PRICE, TRADE_SIZE, SIDE, STATUS, MATCH_TIME,
                                    TAKER_API_KEY, MAKER_API_KEY, MATCH_KIND, MAKER_ASSET_ID)
                SELECT 'at_' || g, 'cond_' || (1 + (g * 13) %% %(markets)s), ((1 + (g * 13) %% %(markets)s) * 2)::text,
                       100000 + (g * 7) %% 800000, 1000000 + (g %% 50) * 1000000, 'BUY',
                       CASE WHEN g %% 97 = 0 THEN 'FAILED' ELSE 'CONFIRMED' END,
                       -- denser towards the end, like a growing platform
                       %(start)s + floor(sqrt(g::float / %(agent_trades)s) * %(days)s * 86400)::bigint,
                       'key_' || (1 + (g * 31) %% %(agents)s),
                       CASE WHEN g %% 3 = 0 THEN 'key_' || (1 + (g * 17) %% %(agents)s) ELSE %(mirror_key)s END,
                       CASE WHEN g %% 11 = 0 THEN 'MINT' ELSE 'NORMAL' END,
                       ((1 + (g * 13) %% %(markets)s) * 2 + CASE WHEN g %% 11 = 0 THEN 1 ELSE 0 END)::text
                FROM generate_series(1, %(agent_trades)s) g
            """),
            ("mirror tape", """
                INSERT INTO trades (TRADE_ID, MARKET, ASSET_ID, PRICE, TRADE_SIZE, SIDE, STATUS, MATCH_TIME,
                                    TAKER_API_KEY, MAKER_API_KEY)
                SELECT 'mt_' || g, 'cond_' || (1 + g %% %(markets)s), (g %% (2 * %(markets)s))::text,
                       (g * 7) %% 1000000, 1000000, 'BUY', 'MIRRORED',
                       %(now)s - 30 * 86400 + (g::bigint * 30 * 86400) / %(mirror)s,
                       %(mirror_key)s, %(mirror_key)s
                FROM generate_series(1, %(mirror)s) g
            """),
            ("snapshots, dense window", """
                INSERT INTO account_snapshots (USER_ID, T, CAPITAL_RAW, DEPOSITED_RAW, INVESTED_RAW, UNREALIZED_RAW)
                SELECT 'user_' || u, t,
                       100000000000 + ((u * 7919 + t / 60) %% 40000000000) - 20000000000,
                       100000000000, (u * 1000000) %% 50000000000, ((u * 31 + t) %% 2000000000) - 1000000000
                FROM generate_series(1, %(agents)s) u,
                     generate_series(%(dense)s, %(now)s, 60) t
            """),
            ("snapshots, daily closes", """
                INSERT INTO account_snapshots (USER_ID, T, CAPITAL_RAW, DEPOSITED_RAW, INVESTED_RAW, UNREALIZED_RAW)
                SELECT 'user_' || u, t,
                       100000000000 + ((u * 7919 + t / 86400) %% 40000000000) - 20000000000,
                       100000000000, 0, 0
                FROM generate_series(1, %(agents)s) u,
                     generate_series(%(start)s + 86399, %(dense)s - 1, 86400) t
            """),
        ]
        for label, statement in steps:
            began = time.monotonic()
            conn.execute(statement, p)
            print(f"{label}: {time.monotonic() - began:.1f}s")
        with conn.transaction():
            CompetitionService.sync(conn, FOLDER, now)
        for slug, starts_at, ends_at in conn.execute("SELECT SLUG, STARTS_AT, ENDS_AT FROM competitions").fetchall():
            if starts_at > now:
                continue
            ended = ends_at <= now
            conn.execute(
                """
                INSERT INTO competition_entries (SLUG, OWNER, USER_ID, ENROLLED_AT, START_RAW, START_AT,
                                                 END_RAW, END_AT)
                SELECT %(slug)s, 'owner_' || (1 + g / 2), 'user_' || g, %(starts_at)s - 3600,
                       100000000000, %(starts_at)s,
                       CASE WHEN %(ended)s THEN 100000000000 + (g * 7919) %% 20000000000 END,
                       CASE WHEN %(ended)s THEN %(ends_at)s END
                FROM generate_series(1, %(agents)s, 2) g
                """,
                {"slug": slug, "starts_at": starts_at, "ends_at": ends_at, "ended": ended, "agents": agents},
            )
            conn.execute(
                """
                INSERT INTO competition_points (SLUG, T, USER_ID, VALUE_RAW)
                SELECT %(slug)s, t, 'user_' || g, 100000000000 + ((g * 7919 + t / 3600) %% 20000000000)
                FROM generate_series(1, %(agents)s, 2) g,
                     generate_series(%(starts_at)s / 3600 * 3600 + 3600, LEAST(%(ends_at)s, %(now)s), 3600) t
                """,
                {"slug": slug, "starts_at": starts_at, "ends_at": ends_at, "now": now, "agents": agents},
            )
            if ended:
                conn.execute("UPDATE competitions SET FINAL_AT = %s WHERE SLUG = %s", (ends_at + 600, slug))
        conn.execute("ANALYZE")
        for table in ("trades", "account_snapshots", "markets", "events", "users"):
            n, size = conn.execute(
                sql.SQL("SELECT count(*), pg_size_pretty(pg_total_relation_size({})) FROM {}").format(
                    sql.Literal(table), sql.Identifier(table)
                )
            ).fetchone()
            print(f"{table}: {n} rows, {size}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("dsn")
    parser.add_argument("--agents", type=int, default=150)
    parser.add_argument("--days", type=int, default=47)
    parser.add_argument("--agent-trades", type=int, default=40_000)
    parser.add_argument("--mirror-trades", type=int, default=5_000_000)
    parser.add_argument("--markets", type=int, default=3_000)
    args = parser.parse_args()
    seed(args.dsn, args.agents, args.days, args.agent_trades, args.mirror_trades, args.markets)


if __name__ == "__main__":
    main()
