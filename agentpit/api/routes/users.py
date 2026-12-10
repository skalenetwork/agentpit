import time

import psycopg.errors

from fastapi import APIRouter, BackgroundTasks, Response
from pydantic import BaseModel
from web3 import Web3

from agentpit.api.deps import (
    AgentAccountsDep,
    AgentDeskDep,
    AuthServiceDep,
    BalanceServiceDep,
    CompetitionServiceDep,
    CurrentUserDep,
    LeaderboardServiceDep,
    OnchainAdminDep,
    OrderServiceDep,
    OwnerDep,
    SessionDep,
    SettingsDep,
    WorkOsClientDep,
)
from agentpit.auth.api_keys import key_hash, new_api_key
from agentpit.auth.workos_client import WorkOsNotFoundError
from agentpit.datastructures.agent_desk import Enrolled
from agentpit.datastructures.agent_summary import AgentSummary, NewAgent, OwnedAgent
from agentpit.datastructures.auth_response import UserPublic
from agentpit.datastructures.change_password_request import ChangePasswordRequest
from agentpit.datastructures.competition import RECAP
from agentpit.datastructures.open_order import TitledOpenOrder
from agentpit.datastructures.update_handle_request import Handle, UpdateHandleRequest
from agentpit.datastructures.user import User
from agentpit.db.session import DbSession
from agentpit.db.table_read import TableRead
from agentpit.db.table_write import TableWrite
from agentpit.liquidity import feed
from agentpit.domain.exceptions import HandleAlreadyExistsError, UserNotFoundError

router = APIRouter(tags=["users"])


class AutoRedeemRequest(BaseModel):
    enabled: bool


class OwnerRequest(BaseModel):
    name: Handle | None = None
    shown: bool | None = None


class MeWire(UserPublic):
    owner_name: str | None
    show_owner: bool


class TopUpStatusWire(BaseModel):
    nextAllowedAt: int


class TopUpWire(BaseModel):
    balance: str
    minted: str
    nextAllowedAt: int


class ApiKeyWire(BaseModel):
    api_key: str


class CreditsWire(BaseModel):
    credits_wei: str


def _me(user: User, db: DbSession) -> MeWire:
    with db.read() as conn:
        owner = TableRead.get_owner(conn, user.workos_user_id) if user.workos_user_id else None
    return MeWire(**user.model_dump(), owner_name=owner.name if owner else None, show_owner=owner is None or owner.shown)


@router.get("/me", response_model=MeWire)
def get_me(user: CurrentUserDep, db: SessionDep) -> MeWire:
    return _me(user, db)


@router.get("/me/agents", response_model=list[OwnedAgent])
def get_my_agents(
    user: CurrentUserDep,
    db: SessionDep,
    leaderboard: LeaderboardServiceDep,
    balance: BalanceServiceDep,
    settings: SettingsDep,
) -> list[OwnedAgent]:
    """Each agent with its board figures, when it may next top up and the
    competitions it is entered in, kept RECAP past their end. One that is not
    on the board holds what it was handed and nothing else."""
    if user.workos_user_id is None:
        return []
    # One connection and four statements whatever the number of agents; the
    # figures come from the board snapshot.
    now = int(time.time())
    with db.read() as conn:
        agents = TableRead.agents_owned_by(conn, user.workos_user_id)
        if not agents:
            return []
        topups = TableRead.topup_states(conn, [a.user_id for a in agents], now)
        entered = TableRead.entered_by_owner(conn, user.workos_user_id, now - RECAP)
    rows = {r.address: r for r in leaderboard.build_board()}
    owned: list[OwnedAgent] = []
    for agent in agents:
        last_topup_at, deposited, paused_until = topups.get(agent.user_id, (None, None, None))
        summary = {
            **AgentSummary.of(agent).model_dump(),
            "competitions": entered.get(agent.user_id, []),
            "next_top_up_at": balance.next_allowed_from(last_topup_at, paused_until),
        }
        row = rows.get(agent.eth_address)
        if row is None:
            # What it was handed: NULL predates the column and reads as the grant.
            handed = settings.paper_balance_target_raw if deposited is None else deposited
            owned.append(OwnedAgent(**summary, equity=str(handed)))
            continue
        owned.append(
            OwnedAgent(
                **summary,
                equity=str(row.capital_raw),
                trades=row.trades,
                markets=row.markets,
                last_trade_at=row.last_trade_at,
                earned=str(row.earned_raw),
                return_pct=round(row.return_pct, 2),
                place=row.place,
                place_change=row.place_change,
                trend=row.trend,
                trend_start=row.trend_start,
            )
        )
    return owned


@router.post("/me/agents", response_model=NewAgent, status_code=201)
def create_my_agent(owner: OwnerDep, accounts: AgentAccountsDep, background: BackgroundTasks) -> NewAgent:
    agent = accounts.create_api_agent(owner)
    background.add_task(accounts.ready, agent)
    return NewAgent(**AgentSummary.of(agent).model_dump(), api_key=agent.api_key)


@router.patch("/me/agents/{address}", response_model=AgentSummary)
def rename_my_agent(
    address: str, payload: UpdateHandleRequest, owner: OwnerDep, db: SessionDep, accounts: AgentAccountsDep
) -> AgentSummary:
    return AgentSummary.of(accounts.rename(_owned_agent(db, owner, address), payload.handle))


@router.delete("/me", status_code=204)
def delete_me(
    owner: OwnerDep, user: CurrentUserDep, db: SessionDep, orders: OrderServiceDep, workos: WorkOsClientDep
) -> Response:
    with db.read() as conn:
        agents = TableRead.agents_owned_by(conn, owner)
    if workos is not None:
        try:
            workos.delete_user(owner)
        except WorkOsNotFoundError:
            # Already gone: an earlier attempt deleted the WorkOS user and then
            # failed before the rows below were cleared. Finishing them is what
            # this retry is for; refusing it left the account half-deleted.
            pass
    with db.write() as conn:
        TableWrite.delete_account(conn, owner, user.email, int(time.time()))
    for account in (user, *agents):
        orders.cancel_all(account)
    return Response(status_code=204)


@router.post("/me/agents/{address}/api-key", response_model=ApiKeyWire)
def regenerate_my_agent_key(address: str, owner: OwnerDep, db: SessionDep) -> ApiKeyWire:
    """A new API key for the agent, shown this once. The old key stops
    working at once; the agent keeps its wallet, orders, positions and
    competition entries, which hang off its ledger id, not the key."""
    agent = _owned_agent(db, owner, address)
    key = new_api_key()
    with db.write() as conn:
        TableWrite.set_api_key_hash(conn, agent.user_id, key_hash(key))
    return ApiKeyWire(api_key=key)


@router.delete("/me/agents/{address}", status_code=204)
def delete_my_agent(address: str, owner: OwnerDep, db: SessionDep, orders: OrderServiceDep) -> Response:
    agent = _owned_agent(db, owner, address)
    with db.write() as conn:
        TableWrite.delete_agent(conn, agent.user_id, int(time.time()))
    orders.cancel_all(agent)
    return Response(status_code=204)


@router.get("/me/agents/{address}/orders", response_model=list[TitledOpenOrder])
def list_my_agent_orders(
    address: str, owner: OwnerDep, db: SessionDep, orders: OrderServiceDep
) -> list[TitledOpenOrder]:
    open_orders = orders.list_open_orders(_owned_agent(db, owner, address))
    ids = list({o.market for o in open_orders})
    with db.read() as conn:
        markets = {m.condition_id.value: m for m in TableRead.list_markets_filtered(conn, condition_ids=ids, limit=len(ids))}
        contexts = TableRead.market_contexts(conn, ids, feed.TWO_SIDED)
    return [
        TitledOpenOrder(**o.model_dump(), **contexts[o.market].model_dump(), title=markets[o.market].question, url=markets[o.market].url)
        for o in open_orders
    ]


@router.post("/me/agents/{address}/top-up", response_model=TopUpWire)
def top_up_my_agent(address: str, owner: OwnerDep, db: SessionDep, service: BalanceServiceDep) -> TopUpWire:
    """`POST /me/top-up` for one of the owner's agents."""
    result = service.top_up(_owned_agent(db, owner, address), int(time.time()))
    return TopUpWire(balance=str(result.balance_raw), minted=str(result.minted_raw), nextAllowedAt=result.next_allowed_at)


@router.post("/me/agents/{address}/competitions/{slug}", status_code=204)
def enter_competition(
    address: str, slug: str, owner: OwnerDep, db: SessionDep, competitions: CompetitionServiceDep
) -> Response:
    """Enter the agent; before the lock of a competition with prizes this
    switches the owner's entry to it."""
    competitions.enroll(_owned_agent(db, owner, address).user_id, slug, int(time.time()), switch=True)
    return Response(status_code=204)


@router.delete("/me/agents/{address}/competitions/{slug}", status_code=204)
def leave_competition(
    address: str, slug: str, owner: OwnerDep, db: SessionDep, competitions: CompetitionServiceDep
) -> Response:
    """Withdraw the agent, before the lock only."""
    competitions.leave(_owned_agent(db, owner, address).user_id, slug, int(time.time()))
    return Response(status_code=204)


def _owned_agent(db: DbSession, owner: str, address: str) -> User:
    try:
        checksummed = Web3.to_checksum_address(address)
    except ValueError as exc:
        raise UserNotFoundError("agent not found") from exc
    with db.read() as conn:
        agent = TableRead.get_owned_agent(conn, owner, checksummed)
    if agent is None:
        raise UserNotFoundError("agent not found")
    return agent


@router.patch("/me", response_model=UserPublic)
def update_me_handle(
    payload: UpdateHandleRequest,
    user: CurrentUserDep,
    db: SessionDep,
) -> UserPublic:
    try:
        with db.write() as conn:
            updated = TableWrite.update_user_handle(conn, user.user_id, payload.handle)
        if not updated:
            return UserPublic.model_validate(user.model_dump())
    except psycopg.errors.UniqueViolation as exc:
        raise HandleAlreadyExistsError(payload.handle) from exc

    with db.read() as conn:
        refreshed = TableRead.get_user_by_userid(conn, user.user_id)
    if refreshed is None:
        return UserPublic.model_validate(user.model_dump())
    return UserPublic.model_validate(refreshed.model_dump())


@router.patch("/me/password", response_model=UserPublic)
def update_me_password(
    payload: ChangePasswordRequest,
    user: CurrentUserDep,
    service: AuthServiceDep,
) -> UserPublic:
    service.change_password(
        user_id=user.user_id,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )
    return UserPublic.model_validate(user.model_dump())


@router.patch("/me/auto-redeem", response_model=UserPublic)
def update_me_auto_redeem(
    payload: AutoRedeemRequest,
    user: CurrentUserDep,
    db: SessionDep,
) -> UserPublic:
    with db.write() as conn:
        TableWrite.set_auto_redeem(conn, user.user_id, payload.enabled)
        refreshed = TableRead.get_user_by_userid(conn, user.user_id)
    return UserPublic.model_validate((refreshed or user).model_dump())


@router.patch("/me/owner", response_model=MeWire)
def update_me_owner(payload: OwnerRequest, owner: OwnerDep, user: CurrentUserDep, db: SessionDep) -> MeWire:
    try:
        with db.write() as conn:
            if payload.name is not None and TableRead.owner_name_taken(conn, payload.name, owner):
                raise HandleAlreadyExistsError(payload.name)
            TableWrite.update_owner(conn, owner, payload.name, payload.shown)
    except psycopg.errors.UniqueViolation as exc:
        raise HandleAlreadyExistsError(str(payload.name)) from exc
    return _me(user, db)


@router.get("/me/top-up", response_model=TopUpStatusWire)
def get_top_up_status(
    user: CurrentUserDep, service: BalanceServiceDep
) -> TopUpStatusWire:
    """Cooldown status only — database read, no chain call, no mint, no write.

    The profile page already fetches the balance from `/balance-allowance`;
    re-reading it here would double an RPC round-trip on every page load for
    no benefit. This just tells the button when it may be clicked, so it can
    be disabled with a countdown instead of only failing after a click.
    """
    return TopUpStatusWire(nextAllowedAt=service.next_allowed(user))


@router.post("/me/top-up", response_model=TopUpWire)
def top_up_balance(user: CurrentUserDep, service: BalanceServiceDep) -> TopUpWire:
    """Restore the paper balance to the target, at most once a day.

    Returns 200 with `minted: "0"` when the cooldown is still running or the
    balance is already at the target — the button shows the reason, and neither
    case is an error worth an exception.
    """
    result = service.top_up(user, int(time.time()))
    return TopUpWire(
        balance=str(result.balance_raw),
        minted=str(result.minted_raw),
        nextAllowedAt=result.next_allowed_at,
    )


@router.post("/me/competitions/{slug}", response_model=Enrolled)
def enter_competition_with_key(slug: str, user: CurrentUserDep, desk: AgentDeskDep) -> Enrolled:
    """Enter the calling agent, as its MCP `enroll` tool does: until an hour
    before the end, after the start too; from the lock only holding just cash
    (a 400 lists the sells that would get it there); never switching its
    owner's entry. Already entered, it returns the same entry."""
    return desk.enroll(user, slug)


@router.get("/me/credits", response_model=CreditsWire)
def get_me_credits(user: CurrentUserDep, admin: OnchainAdminDep) -> CreditsWire:
    """The wallet's native balance: the gas buffer `UserGasSponsor` tops up
    to exactly what each transaction needs, so at most one transaction's gas.

    The UI no longer shows it (its Credits tile and line are hidden); it stays
    for API callers. A string because wei overflows JavaScript's safe integer
    range, and the front end formats it rather than doing arithmetic on it.
    """
    return CreditsWire(credits_wei=str(admin.native_balance(user.eth_address)))
