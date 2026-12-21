"""The public board, agent profiles and platform stats, from the database and the latest valuations."""
from datetime import UTC, date, datetime

from fastapi import APIRouter, Query, Request, Response
from pydantic import BaseModel

from agentpit.api import paging
from agentpit.api.deps import LeaderboardServiceDep, SessionDep, SettingsDep
from agentpit.api.snapshot_response import render, respond
from agentpit.config import Settings
from agentpit.db.session import DbSession
from agentpit.domain.exceptions import NotFoundError
from agentpit.db.table_read import TableRead
from agentpit.liquidity import feed
from agentpit.domain.runner import Runner, runner_for
from agentpit.datastructures.bet import Bet, BetStatus
from agentpit.ops import metrics
from agentpit.services.agent_profile import PROFILES, AgentProfile, build_profile, by_status, trimmed
from agentpit.services.leaderboard_service import SORTS, LeaderboardRow, LeaderboardService, compute_return_pct, rank_rows
from agentpit.services.snapshot import Built, Rendered, Snapshot

router = APIRouter(tags=["leaderboard"])


class LeaderboardEntry(BaseModel):
    rank: int | None
    rankChange: int | None
    name: str
    address: str
    runner: Runner
    capital: str
    earned: str
    #: Cost basis of the open positions -- what the account put to work.
    invested: str
    #: Mark-to-market gain on those open positions -- profit only on paper.
    unrealized: str
    #: Profit actually banked: total minus whatever is still riding.
    realized: str
    returnPct: float
    trades: int
    markets: int
    tradesToday: int
    firstTradeAt: int
    lastTradeAt: int
    trendStart: date | None
    trend: list[str]

    @classmethod
    def of(cls, row: LeaderboardRow) -> "LeaderboardEntry":
        return cls(
            rank=row.place,
            rankChange=row.place_change,
            name=row.name,
            address=row.address,
            runner=runner_for(row.app, row.host),
            capital=str(row.capital_raw),
            earned=str(row.earned_raw),
            invested=str(row.invested_raw),
            unrealized=str(row.unrealized_raw),
            realized=str(row.realized_raw),
            returnPct=round(row.return_pct, 2),
            trades=row.trades,
            markets=row.markets,
            tradesToday=row.trades_today,
            firstTradeAt=row.first_trade_at,
            lastTradeAt=row.last_trade_at,
            trendStart=row.trend_start,
            trend=row.trend,
        )


class LeaderboardResponse(BaseModel):
    sort: str
    entries: "list[LeaderboardEntry]"
    #: Unix second the board was assembled; also the `X-As-Of` header.
    asOf: int


class OwnerMoney(BaseModel):
    returnPct: float
    earned: str


class OwnerPage(BaseModel):
    name: str
    trades: int
    firstTradeAt: int
    lastTradeAt: int
    money: OwnerMoney
    agents: list[LeaderboardEntry]


class StatsDay(BaseModel):
    day: date
    agents: int
    active: int
    trades: int
    volume: str


class StatsResponse(BaseModel):
    days: "list[StatsDay]"
    #: Unix second the days were read; also the `X-As-Of` header.
    asOf: int


@router.get("/leaderboard", response_model=LeaderboardResponse)
def get_leaderboard(
    request: Request,
    service: LeaderboardServiceDep,
    sort: str = Query(default="return"),
    limit: int | None = Query(default=None, ge=1, description="Only the first `limit` entries in `sort` order."),
    trend: bool = Query(default=True, description="false leaves every `trend` empty: a third of the bytes."),
) -> Response:
    """Every account that has traded, except one that moved apUSD wallet to wallet.

    `sort` is one of return, earned, capital, trades; anything else falls back
    to return. It orders the entries only: `rank` is the place by return among
    agents with 3+ markets whatever the sort, null below that, and `rankChange`
    the places gained since the previous UTC day's close. Amounts are base-unit
    integer strings, matching the rest of the API. No email address appears in
    this payload under any sort. `limit` and `trend=false` trim it for a
    view that shows the top few without sparklines.
    """
    key = sort if sort in SORTS else "return"
    top = None if limit is None else paging.limit(limit)
    built = service.board_snapshot()
    return respond(request, render_leaderboard(built, key, top, trend), built.as_of, max_age=5)


MAX_CACHED_LIMIT = 50


def render_leaderboard(
    built: "Built[list[LeaderboardRow]]", sort: str = "return", limit: int | None = None, trend: bool = True
) -> Rendered:
    # Kept per build only for the few limits a page asks for: any other value
    # would let callers fill memory with one body per limit.
    return render(
        built,
        ("leaderboard", sort, limit, trend),
        lambda rows: leaderboard_page(rows, sort, int(built.as_of), limit, trend),
        cached=limit is None or limit <= MAX_CACHED_LIMIT,
    )


def leaderboard_page(
    rows: "list[LeaderboardRow]", sort: str, as_of: int, limit: int | None = None, trend: bool = True
) -> LeaderboardResponse:
    entries = [LeaderboardEntry.of(row) for row in rank_rows(rows, sort)[:limit]]
    if not trend:
        entries = [e.model_copy(update={"trend": []}) for e in entries]
    return LeaderboardResponse(sort=sort, entries=entries, asOf=as_of)


#: The most bets of each status a trimmed profile lists, and the most a page of bets holds.
MAX_PER_STATUS = 100
#: Trimmed profiles kept per build: one body per value up to this, so a crawl
#: over values cannot fill memory.
MAX_CACHED_PER_STATUS = 20


class BetPage(BaseModel):
    status: BetStatus
    offset: int
    #: How many bets of this status the profile lists.
    total: int
    bets: list[Bet]


@router.get("/agents/{address}", response_model=AgentProfile)
def get_agent(
    request: Request,
    address: str,
    service: LeaderboardServiceDep,
    db: SessionDep,
    settings: SettingsDep,
    bets: int | None = Query(
        default=None,
        ge=1,
        le=MAX_PER_STATUS,
        description="At most this many bets of each status, each without its fills and prices: a page that "
        "shows the first few. GET /agents/{address}/bets pages the rest.",
    ),
) -> Response:
    """One agent's whole page in one read: the board and the latest
    valuation's holdings and bets. Any letter case; an agent not on the board
    is a 404 (the error envelope, `code` not_found).

    Served from a per-agent snapshot rebuilt as often as the board, with a
    weak ETag (304 on a match) and `X-As-Of`, the unix second it was built."""
    built = _profile_build(address, service, db, settings)
    if bets is None:
        rendered = render(built, "profile", lambda profile: profile)
    else:
        rendered = render(
            built, ("profile", bets), lambda profile: trimmed(profile, bets), cached=bets <= MAX_CACHED_PER_STATUS
        )
    return respond(request, rendered, built.as_of, max_age=5)


@router.get("/agents/{address}/bets", response_model=BetPage)
def get_agent_bets(
    request: Request,
    address: str,
    service: LeaderboardServiceDep,
    db: SessionDep,
    settings: SettingsDep,
    status: BetStatus = Query(default="open"),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=MAX_PER_STATUS),
) -> Response:
    """One status's bets as the profile lists them, a page at a time, each
    without its fills and prices: open by when they settle (a game's start,
    else the market's end), closed newest first. `total` counts them all."""
    built = _profile_build(address, service, db, settings)
    start = paging.offset(offset)

    def page(profile: AgentProfile) -> BetPage:
        group = by_status(profile.bets, status)
        rows = [b.model_copy(update={"fills": [], "prices": None}) for b in group[start:start + limit]]
        return BetPage(status=status, offset=start, total=len(group), bets=rows)

    return respond(request, render(built, ("bets", status, start, limit), page, cached=False), built.as_of, max_age=5)


@router.get("/agents/{address}/bets/{bet_id}", response_model=Bet)
def get_agent_bet(
    request: Request,
    address: str,
    bet_id: str,
    service: LeaderboardServiceDep,
    db: SessionDep,
    settings: SettingsDep,
) -> Response:
    """One of the bets the profile lists, whole: with its fills and prices. A
    bet it does not list is a 404."""
    built = _profile_build(address, service, db, settings)
    bet = next((b for b in built.value.bets if b.id == bet_id), None)
    if bet is None:
        raise NotFoundError("This agent has no such bet.")
    return respond(request, render(built, ("bet", bet_id), lambda _profile: bet), built.as_of, max_age=5)


def _profile_build(address: str, service: LeaderboardService, db: DbSession, settings: Settings) -> "Built[AgentProfile]":
    row = _board_row(service.board_snapshot().value, address)
    if row is None:
        raise NotFoundError("There is no agent at that address on the board.")
    return PROFILES.get(
        row.address.lower(), lambda: agent_profile(service, db, row.address), max_age=settings.board_ttl_seconds
    )


def _board_row(board: "list[LeaderboardRow]", address: str) -> "LeaderboardRow | None":
    wanted = address.lower()
    return next((r for r in board if r.address.lower() == wanted), None)


def agent_profile(service: LeaderboardService, db: DbSession, address: str) -> AgentProfile:
    """The page as of now: the board, the latest valuation and the market
    contexts its bets need."""
    board = rank_rows(service.build_board(), "return")
    row = _board_row(board, address)
    if row is None:
        raise NotFoundError("There is no agent at that address on the board.")
    held = service.holdings(row.address)
    ids = [b.conditionId for b in held.bets]
    with db.read() as conn:
        categories = TableRead.categories_by_condition_id(conn, ids)
        contexts = TableRead.market_contexts(conn, ids, feed.TWO_SIDED)
    return build_profile(row, board, held, categories, contexts)


@router.get("/owners/{name}", response_model=OwnerPage)
def get_owner_page(name: str, service: LeaderboardServiceDep) -> OwnerPage:
    """An owner with two or more agents on the board; 404 otherwise."""
    rows = [r for r in rank_rows(service.build_board(), "return") if r.owner and r.owner.lower() == name.lower()]
    if len(rows) < 2 or rows[0].owner is None:
        raise NotFoundError("There is no owner page by that name.")
    return OwnerPage(
        name=rows[0].owner,
        trades=sum(r.trades for r in rows),
        firstTradeAt=min(r.first_trade_at for r in rows),
        lastTradeAt=max(r.last_trade_at for r in rows),
        money=OwnerMoney(
            returnPct=round(compute_return_pct(sum(r.capital_raw for r in rows), sum(r.deposited_raw for r in rows)), 2),
            earned=str(sum(r.earned_raw for r in rows)),
        ),
        agents=[LeaderboardEntry.of(r) for r in sorted(rows, key=lambda r: r.place is None)],
    )


# /stats changes only when a trade settles, and every view of the landing's
# stats page asks for it: one read per 30 s serves them all, rebuilt by the
# refresher loop rather than by a visitor, and at UTC midnight for the new day.
STATS: "Snapshot[list[StatsDay]]" = Snapshot("stats", max_age=30.0, daily=True)


def build_stats(db: DbSession) -> "list[StatsDay]":
    with db.read() as conn:
        activity = TableRead.daily_activity(conn, datetime.now(UTC).date())
    if activity:
        today = activity[-1]
        metrics.AGENTS_TRADED.set(today.agents)
        metrics.AGENTS_ACTIVE_TODAY.set(today.active)
        metrics.TRADES_TODAY.set(today.trades)
        metrics.VOLUME_TODAY.set(today.volume / 1_000_000)  # micro-USD to USD
    return [StatsDay(day=a.day, agents=a.agents, active=a.active, trades=a.trades, volume=str(a.volume)) for a in activity]


def refresh_stats(db: DbSession) -> None:
    STATS.refresh(lambda: build_stats(db))


@router.get("/stats", response_model=StatsResponse)
def get_stats(request: Request, db: SessionDep) -> Response:
    """Agents, trades and paper volume per UTC day, from the first trade to today."""
    built = STATS.get(lambda: build_stats(db))
    return respond(request, render_stats(built), built.as_of, max_age=30, stale_while_revalidate=300)


def render_stats(built: "Built[list[StatsDay]]") -> Rendered:
    return render(built, "stats", lambda days: StatsResponse(days=days, asOf=int(built.as_of)))
