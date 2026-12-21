import time

from agentpit.config import Settings
from agentpit.db.session import DbSession
from agentpit.db.table_read import TableRead
from agentpit.liquidity.tape import insert_mirrored_trades
from tests.onchain._helpers import create_market, fresh_client


def test_mirrored_trade_feeds_last_trade_price_but_no_user_feed():
    client = fresh_client()
    m = create_market(client)
    cond = m["condition_id"]["value"]
    yes_token, no_token = m["erc1155_tokens"][0][0], m["erc1155_tokens"][1][0]
    now = int(time.time())

    db = DbSession(Settings().database_url)
    with db.write() as conn:
        insert_mirrored_trades(conn, [
            (cond, yes_token, no_token, 470_000, 1_000_000, "SELL", now - 2),
            (cond, yes_token, no_token, 480_000, 2_500_000, "BUY", now - 1),
        ])

    with db.read() as conn:
        rows = conn.execute(
            "SELECT * FROM tape_prints WHERE YES_TOKEN = %s ORDER BY MATCH_TIME",
            (yes_token,)).fetchall()
        assert conn.execute("SELECT count(*) AS N FROM trades").fetchone()["N"] == 0
    assert len(rows) == 2 and rows[0]["TRADE_ID"] != rows[1]["TRADE_ID"]
    row = rows[1]
    assert row["CONDITION_ID"] == cond
    assert int(row["PRICE"]) == 480_000
    assert row["NO_TOKEN"] == no_token
    assert row["SIDE"] == "BUY"

    # Token-scoped readers see it, and NO prints at 1 - p...
    book = client.get(f"/book?token_id={yes_token}").json()
    assert book["last_trade_price"] == "0.48"
    book = client.get(f"/book?token_id={no_token}").json()
    assert book["last_trade_price"] == "0.52"

    # ...user-scoped feeds can't: trades are keyed by real API keys only.
    with db.read() as conn:
        rows = TableRead.list_trades_for_api_key(conn, "any-real-user-key")
    assert not rows
