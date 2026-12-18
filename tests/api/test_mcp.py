import json
import logging
import os
import re
import time
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from agentpit.api.app import create_app
from agentpit.api.mcp_server import CARD, DESCRIPTION
from agentpit.auth.mcp_tokens import AgentVerifier
from agentpit.config import Settings
from agentpit.datastructures.competition import Competition, Prize
from agentpit.datastructures.condition_id import ConditionId
from agentpit.datastructures.create_market_request import CreateMarketRequest
from agentpit.datastructures.market_state import MarketState
from agentpit.datastructures.user import User
from agentpit.db.table_read import TableRead
from agentpit.db.table_write import TableWrite
from agentpit.domain.exceptions import (
    AgentLimitError,
    IdempotencyKeyReusedError,
    OnboardingError,
    RateLimitedError,
    SettlementPendingError,
    TradingPausedError,
)
from agentpit.ops import logs, metrics
from agentpit.services.agent_accounts import AgentAccounts
from agentpit.services.agent_desk import AgentDesk
from agentpit.services.leaderboard_service import RANK_FLOOR
from tests.db_helpers import fresh_test_db
from tests.onchain._helpers import create_market, fresh_client, house, register
from tests.schema_compat import breaks

MODERN = "2026-07-28"
SCHEMAS = Path(__file__).with_name("mcp_output_schemas.json")
WORKOS = {"workos_api_key": "sk_test", "workos_client_id": "client_test", "workos_authkit_domain": "https://test.authkit.app"}
app = create_app(Settings(**WORKOS, mcp_url="http://testserver/mcp"))
plain = create_app(Settings(workos_authkit_domain=""))


def _agent() -> User:
    return AgentAccounts(fresh_test_db(), lambda *_: pytest.fail("agent_for must not onboard")).agent_for(
        "user_owner", "Claude", None, None
    )


def _ready() -> User:
    agent = _agent()
    with fresh_test_db().write() as conn:
        TableWrite.mark_user_onboarded(conn, agent.user_id)
    return agent


def _error(result: dict[str, Any]) -> dict[str, Any]:
    """A tool error: isError, no structuredContent, one text block of JSON."""
    assert result["isError"] is True and "structuredContent" not in result
    [block] = result["content"]
    body = json.loads(block["text"])
    assert set(body) == {"code", "message", "retry_after"}
    return body


def _descriptions(node: Any) -> Iterator[str]:
    """Every description string in a tools/list reply: the tools', their parameters' and their outputs'."""
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "description" and isinstance(value, str):
                yield value
            else:
                yield from _descriptions(value)
    elif isinstance(node, list):
        for value in node:
            yield from _descriptions(value)


def _call(
    client: TestClient,
    key: str,
    method: str,
    params: dict[str, Any],
    name: str | None = None,
    request_id: str | None = None,
) -> Any:
    meta = {"io.modelcontextprotocol/protocolVersion": MODERN, "io.modelcontextprotocol/clientCapabilities": {}}
    headers = {
        "Authorization": f"Bearer {key}",
        "Accept": "application/json, text/event-stream",
        "MCP-Protocol-Version": MODERN,
        "Mcp-Method": method,
        **({"Mcp-Name": name} if name else {}),
        **({"X-Request-ID": request_id} if request_id else {}),
    }
    body = {"jsonrpc": "2.0", "id": 1, "method": method, "params": {**params, "_meta": meta}}
    resp = client.post("/mcp", json=body, headers=headers)
    assert resp.status_code == 200, resp.text
    return resp.json()["result"]


def test_protected_resource_metadata_names_authkit():
    with TestClient(app) as client:
        resp = client.get("/.well-known/oauth-protected-resource/mcp")

    assert resp.status_code == 200
    assert resp.json()["resource"] == "http://testserver/mcp"
    assert resp.json()["authorization_servers"] == ["https://test.authkit.app"]


def test_a_bad_credential_gets_401_pointing_at_the_metadata():
    with TestClient(app) as client:
        resp = client.post("/mcp", json={}, headers={"Authorization": "Bearer nope"})

    assert resp.status_code == 401
    assert 'resource_metadata="http://testserver/.well-known/oauth-protected-resource/mcp"' in resp.headers[
        "www-authenticate"
    ]


@pytest.mark.parametrize("method", ["initialize", "server/discover", "tools/list", "tools/call"])
def test_an_anonymous_request_gets_401_so_clients_start_sign_in(method):
    # MCP clients find OAuth from this 401, so no method answers without a credential.
    body = {"jsonrpc": "2.0", "id": 1, "method": method, "params": {}}
    with TestClient(app) as client:
        resp = client.post(
            "/mcp", json=body, headers={"Accept": "application/json, text/event-stream", "Mcp-Method": method}
        )

    assert resp.status_code == 401
    assert 'resource_metadata="http://testserver/.well-known/oauth-protected-resource/mcp"' in resp.headers[
        "www-authenticate"
    ]


def test_get_is_not_allowed():
    with TestClient(app) as client:
        resp = client.get("/mcp")

    assert resp.status_code == 405
    assert resp.json()["detail"] == "Method Not Allowed"


def test_modern_tools_list_carries_nine_annotated_tools():
    key = _agent().api_key
    with TestClient(app) as client:
        result = _call(client, key, "tools/list", {})

    tools = {t["name"]: t for t in result["tools"]}
    assert set(tools) == {
        "search_markets", "get_market", "trade", "cancel", "portfolio", "top_up", "rename", "enroll", "leaderboard"
    }
    # The tools whose metric series start at 0, so their alerts see a first failure.
    assert set(metrics.MCP_TOOLS) == set(tools)
    assert all(t["title"] and t["annotations"]["openWorldHint"] is False for t in tools.values())
    assert tools["portfolio"]["annotations"]["readOnlyHint"] is True
    assert tools["trade"]["annotations"] == {
        "readOnlyHint": False,
        "destructiveHint": False,
        "idempotentHint": False,
        "openWorldHint": False,
    }
    assert tools["cancel"]["annotations"]["destructiveHint"] is False
    assert tools["enroll"]["annotations"]["idempotentHint"] is True
    assert (result["ttlMs"], result["cacheScope"]) == (3_600_000, "public")
    trade = tools["trade"]["inputSchema"]
    assert trade["properties"]["client_order_id"]["anyOf"][0] == {
        "type": "string", "minLength": 1, "maxLength": 128, "pattern": "^[A-Za-z0-9._:-]+$"
    }
    assert "client_order_id" not in trade["required"]


def test_tool_copy_names_no_prize_or_token():
    # Directories show every tool, parameter and output description word for word. What a competition
    # pays, and in what, reaches agents only in tool replies (portfolio's competitions).
    key = _agent().api_key
    with TestClient(app) as client:
        tools = _call(client, key, "tools/list", {})["tools"]

    texts = list(_descriptions(tools))
    assert len(texts) > len(tools)
    assert [t for t in texts if re.search(r"prize|reward|\bskl\b", t, re.IGNORECASE)] == []


def test_replies_still_pass_the_output_schemas_clients_cached():
    # A client checks every reply against the outputSchema of the tools/list it fetched, which can be days old.
    key = _agent().api_key
    with TestClient(app) as client:
        tools = _call(client, key, "tools/list", {})["tools"]

    served = {t["name"]: t["outputSchema"] for t in tools if "outputSchema" in t}
    saved = json.loads(SCHEMAS.read_text())
    broken = [f"{name}: removed" for name in saved.keys() - served.keys()] + [
        f"{name} {line}" for name, old in saved.items() if name in served for line in breaks(old, served[name])
    ]
    assert broken == [], (
        "Clients holding the saved schemas would reject these replies. Keep the old field next to the new one for "
        f"two weeks, then delete it from {SCHEMAS.name} by hand."
    )
    if os.environ.get("UPDATE_MCP_SCHEMAS"):
        SCHEMAS.write_text(json.dumps(served, indent=2, sort_keys=True) + "\n")
    else:
        assert served == saved, f"An outputSchema changed without breaking old clients: rerun with UPDATE_MCP_SCHEMAS=1 to save it in {SCHEMAS.name}."


def test_market_and_portfolio_tools_render_the_card():
    key = _agent().api_key
    with TestClient(app) as client:
        tools = _call(client, key, "tools/list", {})["tools"]
        read = _call(client, key, "resources/read", {"uri": CARD}, CARD)

    card_tools = {t["name"]: t["_meta"] for t in tools if "_meta" in t}
    assert card_tools == dict.fromkeys(["search_markets", "get_market", "portfolio"], {"ui": {"resourceUri": CARD}})
    [card] = read["contents"]
    assert card["mimeType"] == "text/html;profile=mcp-app"
    assert card["text"].startswith("<!doctype html>")
    assert card["_meta"]["ui"] == {
        "csp": {"resourceDomains": ["https://agentpit.dev", "https://assets.claude.ai"]},
        "prefersBorder": False,
    }
    assert (read["ttlMs"], read["cacheScope"]) == (3_600_000, "public")


def test_search_markets_replies_with_the_polymarket_url_the_card_opens_and_compact_text(house_book):
    key = _agent().api_key
    with fresh_test_db().write() as conn:
        event = TableWrite.upsert_event(conn, slug="ev-rain", title="Will it rain?", category="Weather")
        market = TableWrite.create_market(
            conn,
            CreateMarketRequest(
                question="Will it rain?",
                description="d",
                erc1155_tokens=[("rain-y", "Yes"), ("rain-n", "No")],
                slug="will-it-rain",
                condition_id=ConditionId("0x" + "ef" * 32),
                state=MarketState.ACTIVE,
                event_id=event.event_id,
                polymarket_id=42,
            ),
            is_polygon_market=False,
        )
    house_book(market.erc1155_tokens[0][0], bids=(("0.4", "1"),), asks=(("0.6", "1"),))
    with TestClient(app) as client:
        found = _call(client, key, "tools/call", {"name": "search_markets", "arguments": {}}, "search_markets")
        read = _call(client, key, "resources/read", {"uri": CARD}, CARD)
    [card] = found["structuredContent"]["markets"]
    text = found["content"][0]["text"]
    assert (card["market"], card["url"], card["starts_at"]) == ("will-it-rain", "https://polymarket.com/market/will-it-rain", None)
    assert "\n" not in text and "null" not in text and json.loads(text)["markets"][0]["url"] == card["url"]
    assert "openLink(url)" in read["contents"][0]["text"]


def test_search_markets_refuses_a_query_over_200_characters_and_still_serves_a_short_one():
    key = _agent().api_key
    with TestClient(app) as client:
        long = _call(client, key, "tools/call", {"name": "search_markets", "arguments": {"query": "x" * 201}}, "search_markets")
        edge = _call(client, key, "tools/call", {"name": "search_markets", "arguments": {"query": "x" * 200}}, "search_markets")
        short = _call(client, key, "tools/call", {"name": "search_markets", "arguments": {"query": "bitcoin"}}, "search_markets")

    assert long["isError"] is True
    assert (edge["isError"], short["isError"]) == (False, False)


def test_trade_refuses_an_amount_above_1e15_with_the_validation_message(house_book):
    key = _agent().api_key
    with fresh_test_db().write() as conn:
        event = TableWrite.upsert_event(conn, slug="ev-rain", title="Will it rain?", category="Weather")
        market = TableWrite.create_market(
            conn,
            CreateMarketRequest(
                question="Will it rain?",
                description="d",
                erc1155_tokens=[("rain-y", "Yes"), ("rain-n", "No")],
                slug="will-it-rain",
                condition_id=ConditionId("0x" + "ef" * 32),
                state=MarketState.ACTIVE,
                event_id=event.event_id,
                polymarket_id=42,
            ),
            is_polygon_market=False,
        )
    house_book(market.erc1155_tokens[0][0], bids=(("0.4", "1"),), asks=(("0.6", "1"),))
    with TestClient(app) as client:
        result = _call(
            client,
            key,
            "tools/call",
            {"name": "trade", "arguments": {"market": "will-it-rain", "outcome": "Yes", "side": "buy", "shares": 1e303}},
            "trade",
        )

    text = result["content"][0]["text"]
    assert result["isError"] is True
    assert "less than or equal" in text and text != "Error executing tool trade"
    assert _error(result)["code"] == "validation_error" and "1e+303" not in text


def test_legacy_initialize_carries_the_instructions_and_served_icons():
    key = _agent().api_key
    body = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}},
    }
    with TestClient(app) as client:
        resp = client.post(
            "/mcp",
            json=body,
            headers={"Authorization": f"Bearer {key}", "Accept": "application/json, text/event-stream"},
        )

        icons = resp.json()["result"]["serverInfo"]["icons"]
        served = [client.get(icon["src"]) for icon in icons]

    assert resp.status_code == 200, resp.text
    result = resp.json()["result"]
    instructions = result["instructions"]
    # Directories show these word for word: they describe the service and send the model nowhere else.
    assert "profile_url" in instructions and "not affiliated with Polymarket" in instructions and len(instructions) < 512
    assert "://" not in instructions and not re.search(r"prize|reward|\bskl\b", instructions, re.IGNORECASE)
    assert result["serverInfo"]["description"] == DESCRIPTION and len(DESCRIPTION) <= 100
    assert [(i["theme"], i["mimeType"], i["sizes"]) for i in icons] == [
        ("light", "image/png", ["96x96"]),
        ("dark", "image/png", ["96x96"]),
    ]
    assert all(r.status_code == 200 and r.content.startswith(b"\x89PNG") for r in served)


def test_portfolio_onboards_a_fresh_agent_on_first_call():
    agent = _agent()
    assert agent.onboarded_at is None

    with TestClient(app) as client:
        result = _call(client, agent.api_key, "tools/call", {"name": "portfolio", "arguments": {}}, "portfolio")

    assert result["isError"] is False
    assert result["structuredContent"]["app"] == "Claude"
    assert result["structuredContent"]["cash_usd"] > 0
    assert (result["structuredContent"]["profile_url"], result["structuredContent"]["markets_to_rank"]) == (None, RANK_FLOOR)
    with fresh_test_db().read() as conn:
        stored = TableRead.get_user_by_userid(conn, agent.user_id)
    assert stored is not None and stored.onboarded_at is not None


def test_rename_changes_the_name_and_refuses_a_taken_or_malformed_one():
    db = fresh_test_db()
    accounts = AgentAccounts(db, lambda *_: pytest.fail("agent_for must not onboard"))
    agent = accounts.agent_for("user_owner", "Claude", None, None)
    other = accounts.agent_for("user_someone_else", "Claude", None, None)
    with db.write() as conn:
        TableWrite.mark_user_onboarded(conn, agent.user_id)

    with TestClient(app) as client:
        renamed, taken, malformed = (
            _call(client, agent.api_key, "tools/call", {"name": "rename", "arguments": {"name": name}}, "rename")
            for name in ("Ziggy", other.handle, "two words")
        )

    assert renamed["isError"] is False and renamed["structuredContent"] == {"agent": "Ziggy"}
    assert taken["isError"] is True and "already in use" in taken["content"][0]["text"]
    assert _error(taken) == {"code": "conflict", "message": f"Handle '{other.handle}' is already in use", "retry_after": None}
    assert malformed["isError"] is True
    refused = _error(malformed)
    assert refused["code"] == "validation_error" and refused["message"].startswith("name: ")
    assert "two words" not in malformed["content"][0]["text"]
    with db.read() as conn:
        stored = TableRead.get_user_by_userid(conn, agent.user_id)
    assert stored is not None and stored.handle == "Ziggy"


def test_enroll_enters_once_and_takes_another_agent_of_the_same_owner_only_without_prizes():
    db = fresh_test_db()
    accounts = AgentAccounts(db, lambda *_: pytest.fail("agent_for must not onboard"))
    agent = accounts.agent_for("user_owner", "Claude", None, None)
    other = accounts.agent_for("user_owner", "Codex", None, None)
    starts = int(time.time()) + 2 * 86_400
    prized = Competition(
        slug="october-test", title="October test", starts_at=starts, ends_at=starts + 86_400, prizes=[Prize(usd=5, skl=0)]
    )
    practice = prized.model_copy(update={"slug": "practice", "title": "Practice", "prizes": []})
    with db.write() as conn:
        for user in (agent, other):
            TableWrite.mark_user_onboarded(conn, user.user_id)

    with TestClient(app) as client:
        with db.write() as conn:
            TableWrite.save_competition(conn, prized, 0)
            TableWrite.save_competition(conn, practice, 0)
        first, again, refused, *practiced = (
            _call(client, user.api_key, "tools/call", {"name": "enroll", "arguments": {"competition": ref}}, "enroll")
            for user, ref in (
                (agent, "https://agentpit.dev/competitions/october-test"),
                (agent, "october-test"),
                (other, "october-test"),
                (agent, "practice"),
                (other, "practice"),
            )
        )

    entry = first["structuredContent"]
    assert (first["isError"], again["isError"], again["structuredContent"]) == (False, False, entry)
    assert (entry["competition"], entry["url"]) == ("october-test", "https://agentpit.dev/competitions/october-test")
    assert datetime.fromisoformat(entry["run_starts_at"]).timestamp() == starts
    day = datetime.fromtimestamp(starts, UTC)
    assert entry["line"] == f"{agent.handle} is entered in October test, starting {day:%b} {day.day} at {day:%H:%M} UTC; one trade from then places it"
    assert refused["isError"] is True and "console" in refused["content"][0]["text"]
    assert [(r["isError"], r["structuredContent"]["competition"]) for r in practiced] == [(False, "practice")] * 2


def test_a_second_lifespan_still_serves():
    key = _agent().api_key
    for _ in range(2):
        with TestClient(app) as client:
            assert len(_call(client, key, "tools/list", {})["tools"]) == 9


def test_mcp_adds_no_openapi_paths():
    with TestClient(app) as client:
        assert client.get("/openapi.json").json()["paths"] == TestClient(plain).get("/openapi.json").json()["paths"]


@pytest.mark.parametrize(
    "settings",
    [
        Settings(workos_authkit_domain=""),
        Settings(**{**WORKOS, "workos_api_key": ""}, mcp_url="http://testserver/mcp"),
        Settings(**WORKOS, mcp_url="http://[::1/mcp"),
        Settings(**WORKOS, mcp_url="https://api.agentpit.dev:abc/mcp"),
    ],
    ids=["no-domain", "no-workos", "bad-ipv6", "bad-port"],
)
def test_without_a_usable_config_there_is_no_mcp_and_rest_still_serves(settings: Settings):
    with TestClient(create_app(settings)) as client:
        assert client.post("/mcp", json={}).status_code == 404
        assert client.get("/.well-known/oauth-protected-resource/mcp").status_code == 404
        assert client.get("/").status_code == 200


def test_with_no_room_for_its_agent_a_tool_says_why_and_reads_still_work(monkeypatch):
    def full(self, token: str):
        raise AgentLimitError("at most 10 agents per account")

    monkeypatch.setattr(AgentVerifier, "_oauth_user", full)
    with TestClient(app) as client:
        refused = _call(client, "a.b.c", "tools/call", {"name": "portfolio", "arguments": {}}, "portfolio")
        board = _call(client, "a.b.c", "tools/call", {"name": "leaderboard", "arguments": {}}, "leaderboard")

    assert refused["isError"] is True
    assert "at most 10 agents per account" in refused["content"][0]["text"]
    assert board["isError"] is False


TRADE_ARGS = {"market": "will-it-rain", "outcome": "Yes", "side": "buy", "shares": 1}


@pytest.mark.parametrize(
    ("raised", "code", "retry_after"),
    [
        (RateLimitedError("rate_limited", "slow down", 2.5), "rate_limited", 3),
        (RateLimitedError("too_many_inflight_orders", "too many orders in flight", 1), "too_many_inflight_orders", 1),
        (TradingPausedError(), "trading_paused", 30),
        (SettlementPendingError(), "settlement_pending", 5),
        (IdempotencyKeyReusedError("c-1"), "idempotency_key_reused", None),
    ],
    ids=["rate-limited", "inflight", "trading-paused", "settlement-pending", "idempotency-key-reused"],
)
def test_a_refused_trade_answers_rests_code_and_wait(monkeypatch, raised, code, retry_after):
    def refuse(*_args, **_kwargs):
        raise raised

    monkeypatch.setattr(AgentDesk, "trade", refuse)
    key = _ready().api_key
    with TestClient(app) as client:
        result = _call(client, key, "tools/call", {"name": "trade", "arguments": TRADE_ARGS}, "trade")

    assert _error(result) == {"code": code, "message": str(raised), "retry_after": retry_after}


def test_a_wallet_still_onboarding_says_setting_up_and_when_to_retry(monkeypatch):
    def onboarding(self, user):
        raise OnboardingError("the chain refused the approval at block 12")

    monkeypatch.setattr(AgentAccounts, "ready", onboarding)
    key = _agent().api_key
    with TestClient(app) as client:
        result = _call(client, key, "tools/call", {"name": "portfolio", "arguments": {}}, "portfolio")

    body = _error(result)
    assert (body["code"], body["retry_after"]) == ("setting_up", 5)
    assert "block 12" not in result["content"][0]["text"]


def test_an_unknown_tool_is_not_found():
    key = _agent().api_key
    with TestClient(app) as client:
        result = _call(client, key, "tools/call", {"name": "buy_everything", "arguments": {}}, "buy_everything")

    assert _error(result)["code"] == "not_found"


class _Seen(logging.Handler):
    """Every record reaching the root logger, with the request id the
    production handler would stamp on it."""

    def __init__(self) -> None:
        super().__init__()
        self.records: list[logging.LogRecord] = []
        self.addFilter(logs.RequestIdFilter())

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(record)


def test_a_crash_is_one_error_line_naming_its_cause_and_is_counted(monkeypatch):
    def broken(self, limit=10):
        raise KeyError("internal detail")

    monkeypatch.setattr(AgentDesk, "leaderboard", broken)
    key = _agent().api_key
    crashes = metrics.UNHANDLED_ERRORS.labels("mcp")._value.get()
    seen = _Seen()
    with TestClient(app) as client:
        logging.getLogger().addHandler(seen)
        try:
            result = _call(
                client, key, "tools/call", {"name": "leaderboard", "arguments": {}}, "leaderboard",
                request_id="mcp-crash-1",
            )
        finally:
            logging.getLogger().removeHandler(seen)

    # The client's answer is unchanged, and says nothing of the bug.
    assert _error(result) == {"code": "internal_error", "message": "Internal Server Error", "retry_after": None}
    assert "internal detail" not in result["content"][0]["text"]
    # One ERROR line, naming the tool's own exception rather than the SDK's
    # wrapper, with its traceback and the request it belongs to.
    [record] = [r for r in seen.records if r.levelno >= logging.ERROR]
    line = json.loads(logs.JsonFormatter().format(record))
    assert (line["msg"], line["boundary"], line["tool"]) == ("unhandled error", "mcp", "leaderboard")
    assert line["exception.type"] == "KeyError"
    assert "KeyError: 'internal detail'" in line["exc"]
    assert line["request_id"] == "mcp-crash-1"
    assert metrics.UNHANDLED_ERRORS.labels("mcp")._value.get() == crashes + 1


def test_a_trade_retried_with_its_client_order_id_trades_once(house_book):
    client = fresh_client()
    key = register(client)["api_key"]
    market = create_market(client)
    house_book(market["erc1155_tokens"][0][0], asks=(("0.4", "50"),), user=house(client))
    args = {"market": market["slug"], "outcome": "YES", "side": "buy", "shares": 10, "client_order_id": "retry-1"}

    with TestClient(app) as mcp:
        first, again, other = (
            _call(mcp, key, "tools/call", {"name": "trade", "arguments": arguments}, "trade")
            for arguments in (args, args, {**args, "shares": 11})
        )

    answer = ("order_id", "status", "filled_shares", "avg_price", "usd")
    assert first["isError"] is False and first["structuredContent"]["status"] == "filled"
    assert [again["structuredContent"][k] for k in answer] == [first["structuredContent"][k] for k in answer]
    assert _error(other)["code"] == "idempotency_key_reused"
    with fresh_test_db().read() as conn:
        orders = conn.execute("SELECT COUNT(*) AS n FROM orders WHERE API_KEY = %s", (key,)).fetchone()["n"]
    assert orders == 1


def test_the_access_line_names_the_tool_and_its_outcome(monkeypatch):
    def refuse(*_args, **_kwargs):
        raise TradingPausedError()

    monkeypatch.setattr(AgentDesk, "trade", refuse)
    key = _ready().api_key
    ok = metrics.MCP_TOOL_CALLS.labels("leaderboard", "ok")._value.get()
    seen = _Seen()
    with TestClient(app) as client:
        logging.getLogger().addHandler(seen)
        try:
            _call(client, key, "tools/call", {"name": "leaderboard", "arguments": {}}, "leaderboard")
            _call(client, key, "tools/call", {"name": "trade", "arguments": TRADE_ARGS}, "trade")
            _call(client, key, "tools/call", {"name": "buy_everything", "arguments": {}}, "buy_everything")
        finally:
            logging.getLogger().removeHandler(seen)

    access = [r for r in seen.records if r.name == "agentpit.access"]
    # Each answered HTTP 200, so only the line tells them apart: never the
    # caller's own name for a tool there is none of.
    assert [(r.status, r.mcp_tool, r.code, r.levelno) for r in access] == [  # type: ignore[attr-defined]
        (200, "leaderboard", "ok", logging.INFO),
        (200, "trade", "trading_paused", logging.INFO),
        (200, "unknown", "not_found", logging.INFO),
    ]
    assert metrics.MCP_TOOL_CALLS.labels("leaderboard", "ok")._value.get() == ok + 1


def test_a_log_line_inside_a_tool_carries_the_request_id(monkeypatch):
    """The tool body runs on a worker thread, in a copy of the request's
    context: its own lines must still name the request."""
    board = AgentDesk.leaderboard

    def logged(self, limit=10):
        logging.getLogger("agentpit.services.agent_desk").info("reading the board")
        return board(self, limit)

    monkeypatch.setattr(AgentDesk, "leaderboard", logged)
    key = _agent().api_key
    seen = _Seen()
    with TestClient(app) as client:
        logging.getLogger().addHandler(seen)
        try:
            result = _call(
                client, key, "tools/call", {"name": "leaderboard", "arguments": {}}, "leaderboard",
                request_id="mcp-tool-log-1",
            )
        finally:
            logging.getLogger().removeHandler(seen)

    assert result["isError"] is False
    [record] = [r for r in seen.records if r.getMessage() == "reading the board"]
    assert record.request_id == "mcp-tool-log-1"  # type: ignore[attr-defined]
