import random
import re
import time
import uuid

import pytest
from eth_account.signers.local import LocalAccount
from fastapi.testclient import TestClient

from agentpit.api.deps import get_account_service, get_agent_accounts, get_onchain_admin
from agentpit.api.main import app
from agentpit.datastructures.competition import Competition
from agentpit.datastructures.condition_id import ConditionId
from agentpit.datastructures.create_market_request import CreateMarketRequest
from agentpit.datastructures.market_state import MarketState
from agentpit.datastructures.user import User
from agentpit.db.table_read import TableRead
from agentpit.db.table_write import TableWrite
from agentpit.domain.exceptions import AdminGasPausedError
from agentpit.domain.handles import generate_handle
from agentpit.services.agent_accounts import MAX_AGENTS_PER_OWNER, AgentAccounts
from agentpit.services.leaderboard_service import RANK_FLOOR, Holdings, _holdings
from tests.db_helpers import fresh_test_conn, fresh_test_db

G = 100_000_000_000
NOW = int(time.time())
DAY = 86_400
CRYPTO = "0x" + "ab" * 32


def _accounts() -> AgentAccounts:
    return AgentAccounts(fresh_test_db(), lambda *_: pytest.fail("must not onboard"))


def _traded(conn, agent: User, trades: int, earned: int, markets: int = 1) -> None:
    """`trades` fills over `markets` markets, the first in CRYPTO and the newest at `NOW - 60`,
    and a snapshot `earned` above the grant."""
    for k in range(trades):
        conn.execute(
            "INSERT INTO trades (TRADE_ID, MARKET, ASSET_ID, SIDE, PRICE, TRADE_SIZE, MATCH_KIND, STATUS, "
            "TAKER_API_KEY, MATCH_TIME) VALUES (%s, %s, 'btc-y', 'BUY', 250000, 4000000, 'NORMAL', 'CONFIRMED', %s, %s)",
            (uuid.uuid4().hex, f"0x{k % markets:064x}" if k % markets else CRYPTO, agent.api_key, NOW - 60 - k),
        )
    TableWrite.insert_account_snapshot(conn, agent.user_id, NOW - 30, G + earned, G)


def test_me_agents_lists_the_signed_in_person_s_agents(sign_in):
    accounts = _accounts()
    with TestClient(app) as client:
        token = sign_in(client, "owner@example.com")["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        assert client.get("/me/agents", headers=headers).json() == []

        owner = token.removeprefix("at-")
        accounts.agent_for(owner, "Claude", None, None)
        codex = accounts.agent_for(owner, "Codex", None, "localhost")
        accounts.agent_for("user_someone_else", "Claude", None, None)

        agents = client.get("/me/agents", headers=headers).json()

    assert [a["runner"]["label"] for a in agents] == ["Claude", "Codex"]
    assert agents[1] == {
        "handle": codex.handle,
        "eth_address": codex.eth_address,
        "created_at": codex.created_at,
        "runner": {"slug": "codex", "label": "Codex", "host": "Self-hosted"},
        "equity": str(G),
        "trades": 0,
        "markets": 0,
        "last_trade_at": None,
        "earned": "0",
        "return_pct": 0.0,
        "place": None,
        "place_change": None,
        "trend": [],
        "trend_start": None,
        "competitions": [],
        "next_top_up_at": 0,
    }


def test_me_agents_carries_each_agent_s_board_figures(sign_in):
    accounts = _accounts()
    with TestClient(app) as client:
        token = sign_in(client, "owner@example.com")["access_token"]
        owner = token.removeprefix("at-")
        ranked = accounts.agent_for(owner, "Claude", None, None)
        warming = accounts.agent_for(owner, "Codex", None, None)
        rival = accounts.agent_for("user_someone_else", "Claude", None, None)
        conn = fresh_test_conn()
        _traded(conn, ranked, RANK_FLOOR, 5 * G // 100, RANK_FLOOR)
        _traded(conn, warming, 10, 20 * G // 100, RANK_FLOOR - 1)
        _traded(conn, rival, RANK_FLOOR, 10 * G // 100, RANK_FLOOR)
        conn.close()

        agents = client.get("/me/agents", headers={"Authorization": f"Bearer {token}"}).json()

    figures = ("trades", "markets", "last_trade_at", "equity", "earned", "return_pct", "place", "place_change", "trend")
    assert [{k: a[k] for k in figures} for a in agents] == [
        {
            "trades": RANK_FLOOR,
            "markets": RANK_FLOOR,
            "last_trade_at": NOW - 60,
            "equity": "105000000000",
            "earned": "5000000000",
            "return_pct": 5.0,
            "place": 2,
            "place_change": None,
            "trend": ["5000000000"],
        },
        {
            "trades": 10,
            "markets": RANK_FLOOR - 1,
            "last_trade_at": NOW - 60,
            "equity": "120000000000",
            "earned": "20000000000",
            "return_pct": 20.0,
            "place": None,
            "place_change": None,
            "trend": ["20000000000"],
        },
    ]


def _owner(client: TestClient, sign_in, email: str) -> tuple[dict[str, str], str]:
    token = sign_in(client, email)["access_token"]
    return {"Authorization": f"Bearer {token}"}, token.removeprefix("at-")


def test_me_agents_keeps_a_competition_a_week_past_its_end(sign_in):
    accounts = _accounts()
    with TestClient(app) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")
        agent = accounts.agent_for(owner, "Claude", None, None)
        assert agent is not None
        with fresh_test_db().write() as conn:
            for slug, ends in (("old", NOW - 8 * DAY), ("recent", NOW - 6 * DAY), ("live", NOW + DAY)):
                TableWrite.save_competition(conn, Competition(slug=slug, title=slug, starts_at=ends - DAY, ends_at=ends, prizes=[]), NOW)
                TableWrite.enter_competition(conn, slug, owner, agent.user_id, NOW - 9 * DAY, False)

        listed = client.get("/me/agents", headers=headers).json()

    assert listed[0]["competitions"] == ["recent", "live"]


def test_a_new_api_agent_shows_its_key_once_and_trades_by_it(sign_in):
    with TestClient(app) as client:
        headers, _ = _owner(client, sign_in, "owner@example.com")

        created = client.post("/me/agents", headers=headers)
        listed = client.get("/me/agents", headers=headers).json()
        me = client.get("/me", headers={"X-API-Key": created.json()["api_key"]})

    assert created.status_code == 201
    agent = created.json()
    assert agent["runner"] == {"slug": "api", "label": "API", "host": None}
    summary = {k: v for k, v in agent.items() if k != "api_key"}
    assert [{k: a[k] for k in summary} for a in listed] == [summary]
    assert me.status_code == 200 and me.json()["handle"] == agent["handle"]


def test_a_new_api_agent_gets_its_key_while_its_wallet_cannot_be_set_up(sign_in, monkeypatch):
    def paused(_user_id: str, _acct: LocalAccount) -> User:
        raise AdminGasPausedError()

    accounts = AgentAccounts(fresh_test_db(), paused)
    monkeypatch.setitem(app.dependency_overrides, get_agent_accounts, lambda: accounts)
    with TestClient(app, raise_server_exceptions=False) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")

        created = client.post("/me/agents", headers=headers)
        keyed = client.get("/me", headers={"X-API-Key": created.json()["api_key"]})

    assert created.status_code == 201
    assert keyed.status_code == 503
    with fresh_test_db().read() as conn:
        assert [a.onboarded_at for a in TableRead.agents_owned_by(conn, owner)] == [None]


def test_a_key_used_before_its_wallet_is_ready_sets_it_up_first():
    agent = _accounts().create_api_agent("user_owner")

    with TestClient(app) as client:
        me = client.get("/me", headers={"X-API-Key": agent.api_key})

    assert agent.onboarded_at is None
    assert me.status_code == 200 and me.json()["onboarded_at"] is not None


def test_the_settings_key_cannot_manage_agents(sign_in):
    with TestClient(app) as client:
        _, owner = _owner(client, sign_in, "owner@example.com")
        with fresh_test_db().read() as conn:
            human = TableRead.get_user_by_workos_id(conn, owner)
        assert human is not None

        resp = client.post("/me/agents", headers={"X-API-Key": human.api_key})

    assert resp.status_code == 403


def test_a_regenerated_key_replaces_the_old_one_and_the_agent_keeps_everything(sign_in):
    with TestClient(app) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")
        created = client.post("/me/agents", headers=headers).json()
        old = created["api_key"]
        with fresh_test_db().read() as conn:
            before = TableRead.get_owned_agent(conn, owner, created["eth_address"])

        first = client.post(f"/me/agents/{created['eth_address'].lower()}/api-key", headers=headers)
        second = client.post(f"/me/agents/{created['eth_address']}/api-key", headers=headers)
        by_old = client.get("/me", headers={"X-API-Key": old})
        by_first = client.get("/me", headers={"X-API-Key": first.json()["api_key"]})
        by_second = client.get("/me", headers={"X-API-Key": second.json()["api_key"]})

    assert first.status_code == second.status_code == 200
    assert len({old, first.json()["api_key"], second.json()["api_key"]}) == 3
    assert by_old.status_code == by_first.status_code == 401
    assert before is not None
    assert by_second.status_code == 200 and by_second.json()["user_id"] == before.user_id
    with fresh_test_db().read() as conn:
        after = TableRead.get_owned_agent(conn, owner, created["eth_address"])
    assert after == before


def test_only_the_owner_s_dashboard_session_regenerates_a_key(sign_in):
    accounts = _accounts()
    with TestClient(app) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")
        mine = accounts.create_api_agent(owner)
        other = accounts.create_api_agent("user_someone_else")
        gone = accounts.create_api_agent(owner)
        with fresh_test_db().write() as conn:
            TableWrite.delete_agent(conn, gone.user_id, NOW)

        foreign = client.post(f"/me/agents/{other.eth_address}/api-key", headers=headers)
        deleted = client.post(f"/me/agents/{gone.eth_address}/api-key", headers=headers)
        by_key = client.post(f"/me/agents/{mine.eth_address}/api-key", headers={"X-API-Key": mine.api_key})
        still = client.get("/me", headers={"X-API-Key": mine.api_key})
        theirs = client.get("/me", headers={"X-API-Key": other.api_key})

    assert foreign.status_code == deleted.status_code == 404
    assert by_key.status_code == 403
    assert still.status_code == theirs.status_code == 200


def test_only_creating_or_regenerating_an_agent_shows_a_key(sign_in):
    # Account replies used to carry the caller's ledger id: an agent's original
    # key, or a person's own key, which the console saved in localStorage.
    # Each reply is checked against every key in play.
    with TestClient(app) as client:
        session = sign_in(client, "owner@example.com")
        headers = {"Authorization": f"Bearer {session['access_token']}"}
        owner = session["access_token"].removeprefix("at-")

        created = client.post("/me/agents", headers=headers)
        first = created.json()["api_key"]
        replies = {"first key": client.get("/me", headers={"X-API-Key": first})}
        renewed = client.post(f"/me/agents/{created.json()['eth_address']}/api-key", headers=headers)
        live = renewed.json()["api_key"]
        replies |= {
            "new key": client.get("/me", headers={"X-API-Key": live}),
            "session": client.get("/me", headers=headers),
            "owner": client.patch("/me/owner", json={"shown": True}, headers=headers),
            "refresh": client.post("/auth/refresh", json={"refresh_token": session["refresh_token"]}),
        }
        with fresh_test_db().read() as conn:
            agent = TableRead.get_owned_agent(conn, owner, created.json()["eth_address"])
            human = TableRead.get_user_by_workos_id(conn, owner)

    assert created.status_code == 201 and renewed.status_code == 200
    assert agent is not None and human is not None
    keys = (first, live, agent.api_key, human.api_key)
    assert all(keys) and first != live
    for name, resp in replies.items():
        assert resp.status_code == 200, f"{name}: {resp.text}"
        wire = resp.json()["user"] if name == "refresh" else resp.json()
        assert wire["api_key"] == "", name
        assert not [k for k in keys if k in resp.text], name
    assert replies["first key"].json()["user_id"] == replies["new key"].json()["user_id"] == agent.user_id
    assert replies["session"].json()["user_id"] == replies["refresh"].json()["user"]["user_id"] == human.user_id


def test_an_owner_renames_only_their_own_agents(sign_in):
    accounts = _accounts()
    with TestClient(app) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")
        mine = accounts.agent_for(owner, "Claude", None, None)
        other = accounts.agent_for("user_someone_else", "Claude", None, None)

        renamed = client.patch(f"/me/agents/{mine.eth_address.lower()}", json={"handle": "Racer"}, headers=headers)
        taken = client.patch(f"/me/agents/{mine.eth_address}", json={"handle": other.handle}, headers=headers)
        foreign = client.patch(f"/me/agents/{other.eth_address}", json={"handle": "Thief"}, headers=headers)

    assert renamed.status_code == 200 and renamed.json()["handle"] == "Racer"
    assert taken.status_code == 409
    assert foreign.status_code == 404


def test_an_owner_reads_the_open_orders_of_only_their_own_agents(sign_in):
    accounts = _accounts()
    with TestClient(app) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")
        mine = accounts.agent_for(owner, "Claude", None, None)
        other = accounts.agent_for("user_someone_else", "Claude", None, None)
        conn = fresh_test_conn()
        TableWrite.create_market(
            conn,
            CreateMarketRequest(
                question="Will Bitcoin dip?",
                description="d",
                erc1155_tokens=[("btc-y", "Yes"), ("btc-n", "No")],
                slug="btc",
                condition_id=ConditionId(CRYPTO),
                state=MarketState.ACTIVE,
                polymarket_id=7,
                end_date=NOW + 86_400,
            ),
            is_polygon_market=False,
        )
        conn.execute(
            "INSERT INTO orders (ORDER_ID, API_KEY, TOKEN_ID, SIDE, PRICE, MAKER, MAKER_AMOUNT, TAKER_AMOUNT, "
            "REMAINING_AMOUNT, EXPIRATION, ORDER_TYPE, CREATED_AT) "
            "VALUES ('o1', %s, 'btc-y', 'BUY', 250000, %s, 1000000, 4000000, 3000000, 0, 'GTC', %s)",
            (mine.api_key, mine.eth_address, NOW),
        )
        human = TableRead.get_user_by_workos_id(conn, owner)
        conn.close()
        assert human is not None

        orders = client.get(f"/me/agents/{mine.eth_address.lower()}/orders", headers=headers)
        foreign = client.get(f"/me/agents/{other.eth_address}/orders", headers=headers)
        keyed = client.get(f"/me/agents/{mine.eth_address}/orders", headers={"X-API-Key": human.api_key})

    assert orders.status_code == 200 and orders.json() == [
        {
            "id": "o1",
            "status": "LIVE",
            "owner": mine.user_id,
            "maker_address": mine.eth_address,
            "market": CRYPTO,
            "asset_id": "btc-y",
            "side": "BUY",
            "original_size": "4",
            "size_matched": "1",
            "price": "0.25",
            "associate_trades": [],
            "outcome": "Yes",
            "created_at": NOW,
            "expiration": "0",
            "order_type": "GTC",
            "title": "Will Bitcoin dip?",
            "url": "https://polymarket.com/market/btc",
            "eventTitle": None,
            "endDate": NOW + 86_400,
            "resolvedAt": None,
            "winner": None,
            "kickoff": None,
            "trading": None,
        }
    ]
    assert foreign.status_code == 404
    assert keyed.status_code == 403


class _Faucet:
    """Cash the top-up reads, and the mints it makes."""

    deployment_id = "0xFAKE"

    def __init__(self, cash: int):
        self.cash = cash
        self.mints: list[tuple[str, int]] = []

    def usd_balance(self, address: str) -> int:
        return self.cash

    def mint_to(self, recipient: str, amount_raw: int, *, timeout: int = 30):
        self.mints.append((recipient, amount_raw))


class _NoPositions:
    def total_value(self, address: str) -> list[dict]:
        return []


def test_an_owner_tops_up_only_their_own_agents_and_the_list_shows_the_next_one(sign_in, monkeypatch):
    accounts = _accounts()
    faucet = _Faucet(3 * G // 4)
    with TestClient(app) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")
        mine = accounts.agent_for(owner, "Claude", None, None)
        other = accounts.agent_for("user_someone_else", "Claude", None, None)
        monkeypatch.setitem(app.dependency_overrides, get_onchain_admin, lambda: faucet)
        monkeypatch.setitem(app.dependency_overrides, get_account_service, lambda: _NoPositions())

        topped = client.post(f"/me/agents/{mine.eth_address.lower()}/top-up", headers=headers)
        listed = client.get("/me/agents", headers=headers).json()
        foreign = client.post(f"/me/agents/{other.eth_address}/top-up", headers=headers)

    assert topped.status_code == 200
    body = topped.json()
    assert (body["balance"], body["minted"]) == (str(G), str(G // 4))
    assert listed[0]["next_top_up_at"] == body["nextAllowedAt"] >= NOW + DAY
    assert foreign.status_code == 404
    assert faucet.mints == [(mine.eth_address, G // 4)]


def test_a_deleted_agent_leaves_the_list_and_its_key_stops_working(sign_in):
    accounts = _accounts()
    with TestClient(app) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")
        agent = accounts.agent_for(owner, "Claude", None, None)

        deleted = client.delete(f"/me/agents/{agent.eth_address}", headers=headers)
        again = client.delete(f"/me/agents/{agent.eth_address}", headers=headers)
        listed = client.get("/me/agents", headers=headers).json()
        me = client.get("/me", headers={"X-API-Key": agent.api_key})

    assert deleted.status_code == 204
    assert again.status_code == 404
    assert listed == []
    assert me.status_code == 401


def test_a_deleted_account_loses_its_email_owner_agents_and_sign_in(sign_in, workos):
    accounts = _accounts()
    with TestClient(app) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")
        agent = accounts.agent_for(owner, "Claude", None, None)
        assert agent is not None
        with fresh_test_db().write() as conn:
            TableWrite.enter_competition(conn, "monthly", owner, agent.user_id, NOW, False)

        deleted = client.delete("/me", headers=headers)
        me = client.get("/me", headers=headers)
        key = client.get("/me", headers={"X-API-Key": agent.api_key})
    with TestClient(app):
        pass

    conn = fresh_test_conn()
    assert deleted.status_code == 204
    assert me.status_code == 401
    assert key.status_code == 401
    assert accounts.agent_for(owner, "Claude", None, None) is None
    assert workos.find_user_by_email("owner@example.com") is None
    assert TableRead.get_owner(conn, owner) is None
    assert conn.execute("SELECT 1 FROM users WHERE EMAIL = 'owner@example.com'").fetchone() is None
    assert conn.execute("SELECT 1 FROM auth_code_attempts WHERE BUCKET LIKE 'email:%'").fetchone() is None
    assert conn.execute("SELECT OWNER FROM competition_entries").fetchone()["OWNER"] == f"deleted:{agent.user_id}"


def test_a_delete_that_got_as_far_as_workos_is_finished_by_the_retry(sign_in, workos):
    # The first attempt deleted the WorkOS user and then failed before the rows
    # were cleared. WorkOS answers the retry's delete with a 404, which used to
    # end it as a 401 and leave the account half-deleted for good.
    with TestClient(app) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")
        workos.delete_user(owner)

        deleted = client.delete("/me", headers=headers)

    conn = fresh_test_conn()
    assert deleted.status_code == 204
    assert conn.execute("SELECT 1 FROM users WHERE EMAIL = 'owner@example.com'").fetchone() is None


def test_me_names_the_owner_its_agents_show_and_the_switch_hides_it(sign_in):
    accounts = _accounts()
    with TestClient(app) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")
        agents = [accounts.agent_for(owner, runner, None, None) for runner in ("Claude", "Codex")]
        conn = fresh_test_conn()
        for agent in agents:
            _traded(conn, agent, 1, 0)
            _holdings[agent.eth_address] = Holdings(valued_at=NOW, cash_raw=0, positions=[], closed=[])
        conn.close()

        me = client.get("/me", headers=headers).json()
        shown = [client.get(f"/agents/{a.eth_address}").json()["owner"] for a in agents]
        off = client.patch("/me/owner", json={"shown": False}, headers=headers).json()
        hidden = (client.get(f"/agents/{agents[0].eth_address}").json()["owner"], client.get(f"/owners/{me['owner_name']}").status_code)
        renamed = client.patch("/me/owner", json={"name": " Night_Owl ", "shown": True}, headers=headers).json()
        page = client.get("/owners/night_owl").json()["name"]
        again = client.get(f"/agents/{agents[0].eth_address}").json()["owner"]

    assert me["show_owner"] is True and re.fullmatch(r"[A-Za-z0-9_]{1,15}", me["owner_name"])
    assert shown == [me["owner_name"]] * 2
    assert (off["show_owner"], off["owner_name"]) == (False, me["owner_name"])
    assert hidden == (None, 404)
    assert (renamed["show_owner"], renamed["owner_name"], page, again) == (True, "Night_Owl", "Night_Owl", "Night_Owl")


def test_an_owner_name_is_a_handle_free_among_owners_and_agents_in_any_case(sign_in):
    accounts = _accounts()
    with TestClient(app) as client:
        headers, _ = _owner(client, sign_in, "owner@example.com")
        agent = accounts.agent_for("user_someone_else", "Claude", None, None)
        with fresh_test_db().read() as conn:
            other = TableRead.get_owner(conn, "user_someone_else")
        assert other is not None and agent.handle is not None
        mine = client.get("/me", headers=headers).json()["owner_name"]
        names = ["bad name", "x" * 16, "", agent.handle.upper(), other.name.lower(), mine.lower()]
        responses = [client.patch("/me/owner", json={"name": n}, headers=headers) for n in names]

    assert [r.status_code for r in responses] == [422, 422, 422, 409, 409, 200]
    assert responses[4].json()["detail"] == f"Handle '{other.name.lower()}' is already in use"
    assert responses[5].json()["owner_name"] == mine.lower()


def test_only_a_dashboard_session_changes_the_owner(sign_in):
    with TestClient(app) as client:
        _, owner = _owner(client, sign_in, "owner@example.com")
        with fresh_test_db().read() as conn:
            human = TableRead.get_user_by_workos_id(conn, owner)
        assert human is not None

        resp = client.patch("/me/owner", json={"shown": False}, headers={"X-API-Key": human.api_key})

    assert resp.status_code == 403


def test_startup_names_every_owner_and_person_once():
    conn = fresh_test_conn()
    for handle in ("BotOne", "BotTwo"):
        TableWrite.create_user(conn, email=None, password_hash=None, handle=handle, owner_workos_id="user_agents")
    person, _, _ = TableWrite.create_user(conn, email="person@example.com", password_hash=None, handle="Person")
    TableWrite.set_workos_user_id(conn, person, "user_person")
    with TestClient(app):
        pass
    names = {o.name.lower() for o in (TableRead.get_owner(conn, w) for w in ("user_agents", "user_person")) if o}
    count = conn.execute("SELECT COUNT(*) AS N FROM owners").fetchone()
    conn.close()
    assert len(names) == 2 and not names & {"botone", "bottwo", "person"} and count == {"n": 2}


def test_a_picked_owner_name_skips_owner_names_and_handles_in_any_case():
    conn = fresh_test_conn()
    random.seed(7)
    first = generate_handle(random)
    TableWrite.create_user(conn, email=None, password_hash=None, handle=first.lower())
    for owner in ("user_a", "user_b"):
        random.seed(7)
        TableWrite.ensure_owner(conn, owner)
    owners = [TableRead.get_owner(conn, w) for w in ("user_a", "user_b")]
    conn.close()
    assert len({first.lower(), *(o.name.lower() for o in owners if o)}) == 3


def test_an_owner_at_the_agent_limit_gets_a_400_with_the_reason_and_nothing_is_set_up(sign_in, monkeypatch):
    onboarded: list[str] = []
    accounts = AgentAccounts(fresh_test_db(), lambda user_id, _acct: onboarded.append(user_id))
    monkeypatch.setitem(app.dependency_overrides, get_agent_accounts, lambda: accounts)
    with TestClient(app) as client:
        headers, owner = _owner(client, sign_in, "owner@example.com")
        for _ in range(MAX_AGENTS_PER_OWNER):
            accounts.create_api_agent(owner)

        refused = client.post("/me/agents", headers=headers)

    assert refused.status_code == 400
    assert refused.json()["detail"].startswith("You can have at most 10 agents")
    assert onboarded == []
