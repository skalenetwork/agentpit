import time
import uuid

from agentpit.config import Settings
from agentpit.db.session import DbSession
from agentpit.db.table_create import TableCreate
from agentpit.db.table_read import TableRead
from tests.db_helpers import fresh_test_conn, insert_tape_print

DAY = 86_400


def test_last_trade_prices_for_tokens_latest_tape_print():
    db = DbSession(Settings().database_url)
    with db.write() as conn:
        insert_tape_print(conn, "A", None, 300_000, 100)
        insert_tape_print(conn, "A", None, 320_000, 200)  # latest print
        insert_tape_print(conn, "B", None, 500_000, 50)
        # An agent fill at a later time and another price never prints.
        conn.execute(
            "INSERT INTO trades (TRADE_ID, ASSET_ID, PRICE, MATCH_TIME, STATUS) VALUES (%s, 'A', 999000, 300, 'CONFIRMED')",
            (uuid.uuid4().hex,),
        )
    with db.read() as conn:
        lasts = TableRead.last_trade_prices_for_tokens(conn, ["A", "B", "C"])
        assert TableRead.last_trade_prices_for_tokens(conn, []) == {}
    assert lasts == {"A": 320_000, "B": 500_000}


def _partition_scans(node: dict, parents: tuple = ()) -> "list[tuple[dict, tuple]]":
    """Every scan of a `tape_prints` partition in the plan, with its
    ancestors' node types, nearest first."""
    here = [(node, parents)] if node.get("Relation Name", "").startswith("tape_prints") else []
    for child in node.get("Plans", []):
        here += _partition_scans(child, (node["Node Type"], *parents))
    return here


def test_last_prices_read_one_print_per_token_and_side_however_long_the_tape():
    conn = fresh_test_conn()
    now = int(time.time())
    # 3,000 prints per market over the last three weeks, so every token has
    # prints in three or four partitions: YES on YES_TOKEN, NO on NO_TOKEN;
    # the newest is a second ago for market a and a day ago for market b.
    for yes, no, last in (("ya", "na", now - 1), ("yb", "nb", now - DAY)):
        first = last - 2999 * 600
        TableCreate.ensure_tape_partitions(conn, first, last)
        conn.execute(
            "INSERT INTO tape_prints (TRADE_ID, YES_TOKEN, NO_TOKEN, PRICE, TRADE_SIZE, SIDE, MATCH_TIME) "
            "SELECT %s || g, %s, %s, 100000 + g, 1, 'BUY', %s + g * 600 FROM generate_series(0, 2999) g",
            (yes, yes, no, first),
        )
    held_in = conn.execute("SELECT count(DISTINCT tableoid) AS N FROM tape_prints WHERE YES_TOKEN = 'ya'").fetchone()
    assert held_in["N"] >= 3
    conn.execute("ANALYZE tape_prints")
    tokens = ["ya", "na", "yb", "nb", "none"]
    sent = {}

    class _Spy:
        def execute(self, sql, params):
            sent.update(sql=sql, params=params)
            return conn.execute(sql, params)

    lasts = TableRead.last_trade_prices_for_tokens(_Spy(), tokens)
    plan = conn.execute("EXPLAIN (ANALYZE, FORMAT JSON) " + sent["sql"], sent["params"]).fetchone()
    conn.close()

    assert lasts == {"ya": 102_999, "na": 897_001, "yb": 102_999, "nb": 897_001}
    scans = _partition_scans(next(iter(plan.values()))[0]["Plan"])
    # One index probe per partition, never a walk that filters out other
    # tokens' prints. (EXPLAIN reports rows as a per-loop average rounded
    # to a whole number, too coarse here to count rows read.)
    assert scans and all(s["Node Type"] in ("Index Scan", "Index Only Scan") for s, _ in scans)
    assert not any(s.get("Rows Removed by Filter") for s, _ in scans)
    # Partitions in order, newest first, under the LIMIT: a Merge Append
    # would read every partition's newest print for every token.
    assert all(parents[:2] == ("Append", "Limit") for _, parents in scans)
    # ...and it stops at the first partition with a print: older ones ran
    # for fewer tokens than the newest.
    loops = [s["Actual Loops"] for s, _ in scans]
    assert min(loops) < max(loops)
