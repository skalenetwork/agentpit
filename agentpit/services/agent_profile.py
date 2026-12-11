"""One agent's public page: its board row and the latest valuation's holdings and bets."""
import math
from datetime import date
from typing import Literal, get_args

from pydantic import BaseModel

from agentpit.datastructures.bet import CLOSED_SHOWN, Bet, BetStatus
from agentpit.datastructures.market_context import MarketContext
from agentpit.domain.runner import Runner, runner_for
from agentpit.services.leaderboard_service import Holdings, LeaderboardRow, share_text
from agentpit.services.snapshot import SnapshotMap

Tag = Literal["busiest", "closestBattle"]


class Neighbour(BaseModel):
    place: int | None
    name: str
    address: str
    returnPct: float
    trades: int


class Standing(BaseModel):
    place: int | None
    placeChange: int | None
    rankedCount: int
    warmingCount: int
    gap: float | None
    tags: list[Tag]
    neighbours: list[Neighbour]


class Money(BaseModel):
    returnPct: float
    capital: str
    deposited: str
    earned: str
    trendStart: date | None
    trend: list[str]


class BetTotal(BaseModel):
    n: int
    pnl: str
    #: What these bets are worth now, summed: open at the mark, settled and not yet paid out at the payout.
    value: str
    #: How many of them the full profile's `bets` lists: every open bet, the closed among the newest CLOSED_SHOWN.
    listed: int


class BetTotals(BaseModel):
    open: BetTotal
    won: BetTotal
    lost: BetTotal
    sold: BetTotal
    split: BetTotal


ActivityKind = Literal["buy", "sell", "paid", "lost"]


class Activity(BaseModel):
    """One line of the agent's latest activity: a fill, a payout or a loss, a
    burst on one bet folded into one line (`n` fills, `dollars` summed)."""
    at: int
    kind: ActivityKind
    #: The bet's `id`; the bet is always among the profile's `bets`.
    bet: str
    dollars: str
    n: int


class AgentProfile(BaseModel):
    name: str
    address: str
    owner: str | None
    runner: Runner
    trades: int
    markets: int
    firstTradeAt: int
    lastTradeAt: int
    valuedAt: int
    standing: Standing
    share: str
    money: Money
    bets: list[Bet]
    betTotals: BetTotals
    latest: list[Activity]


#: Lines in `latest`: the agent page shows five of them.
LATEST = 8
#: A burst: the same kind on the same bet, each fill within an hour of the one after it.
BURST_S = 3_600


def settles(bet: Bet) -> float:
    """When an open bet settles, the order the page lists open bets in: a game's start, else the market's end."""
    return bet.kickoff if bet.kickoff is not None else bet.endDate if bet.endDate is not None else math.inf


def by_status(bets: list[Bet], status: BetStatus) -> list[Bet]:
    """One status's bets in the page's order: open by when they settle, closed newest first."""
    group = [b for b in bets if b.status == status]
    return sorted(group, key=settles) if status == "open" else group


def latest_activity(bets: list[Bet], limit: int = LATEST) -> list[Activity]:
    """The newest events first: every fill (a payout of nothing left out) and each
    lost bet's close, a burst folded into one before the limit."""
    events: list[tuple[int, ActivityKind, str, int]] = []
    for b in bets:
        for f in b.fills:
            kind: ActivityKind = "buy" if f.side == "BUY" else "sell" if f.side == "SELL" else "paid"
            if kind != "paid" or int(f.dollars) > 0:
                events.append((f.at, kind, b.id, int(f.dollars)))
        if b.status == "lost" and b.closedAt is not None:
            events.append((b.closedAt, "lost", b.id, int(b.pnl)))
    events.sort(key=lambda e: -e[0])
    folded: list[Activity] = []
    oldest = 0
    for at, kind, bet, dollars in events:
        last = folded[-1] if folded else None
        if last and last.kind == kind and last.bet == bet and oldest - at <= BURST_S:
            folded[-1] = last.model_copy(update={"dollars": str(int(last.dollars) + dollars), "n": last.n + 1})
        elif len(folded) == limit:
            break
        else:
            folded.append(Activity(at=at, kind=kind, bet=bet, dollars=str(dollars), n=1))
        oldest = at
    return folded


def _highlights(bets: list[Bet]) -> set[str]:
    """The best and the worst closed bet by profit or loss in whole dollars, every tie kept."""
    money = {b.id: math.floor(int(b.pnl) / 1e6 + 0.5) for b in bets if b.status != "open"}
    best, worst = max(money.values(), default=0), min(money.values(), default=0)
    return {i for i, m in money.items() if (m == best and m > 0) or (m == worst and m < 0)}


def trimmed(profile: AgentProfile, per_status: int) -> AgentProfile:
    """The profile with at most `per_status` bets of each status in the page's
    order, and the bets its `latest` and its best and worst bet name, each
    without its fills and prices. The bets keep the full profile's order."""
    keep = {b.id for s in get_args(BetStatus) for b in by_status(profile.bets, s)[:per_status]}
    keep |= {a.bet for a in profile.latest} | _highlights(profile.bets)
    return profile.model_copy(
        update={"bets": [b.model_copy(update={"fills": [], "prices": None}) for b in profile.bets if b.id in keep]}
    )


def build_profile(
    row: LeaderboardRow,
    board: list[LeaderboardRow],
    held: Holdings,
    categories: dict[str, str],
    contexts: dict[str, MarketContext],
) -> AgentProfile:
    """`board` in return order. Returns compare as the board shows them, rounded
    to 2 places, so every tie resolves the way the landing resolves it."""
    shown = {r.address: round(r.return_pct, 2) for r in board}
    ranked = [r for r in board if r.place is not None]
    warming = sorted((r for r in board if r.place is None), key=lambda r: r.markets, reverse=True)
    own = ranked if row.place else warming
    i = own.index(row)
    start = min(max(0, i - 2), max(0, len(own) - 5))
    gap = None
    if row.place and len(ranked) > 1:
        gap = round(abs(shown[row.address] - shown[ranked[i - 1 if i else 1].address]), 2)

    tags: list[Tag] = []
    if ranked and max(ranked, key=lambda r: r.trades) is row:
        tags.append("busiest")
    pairs = list(zip(ranked, ranked[1:]))
    if pairs and row in min(pairs, key=lambda p: abs(shown[p[0].address] - shown[p[1].address])):
        tags.append("closestBattle")

    totals = {s: [b for b in held.bets if b.status == s] for s in get_args(BetStatus)}
    listed = totals["open"] + [b for b in held.bets if b.status != "open"][:CLOSED_SHOWN]
    bets = [
        b.model_copy(
            update={"category": categories.get(b.conditionId), **contexts.get(b.conditionId, MarketContext()).model_dump()}
        )
        for b in listed
    ]

    return AgentProfile(
        name=row.name,
        address=row.address,
        owner=row.owner if row.owner and sum(r.owner == row.owner for r in board) > 1 else None,
        runner=runner_for(row.app, row.host),
        trades=row.trades,
        markets=row.markets,
        firstTradeAt=row.first_trade_at,
        lastTradeAt=row.last_trade_at,
        valuedAt=held.valued_at,
        standing=Standing(
            place=row.place,
            placeChange=row.place_change,
            rankedCount=len(ranked),
            warmingCount=len(warming),
            gap=gap,
            tags=tags,
            neighbours=[
                Neighbour(
                    place=start + k + 1 if row.place else None,
                    name=r.name,
                    address=r.address,
                    returnPct=shown[r.address],
                    trades=r.trades,
                )
                for k, r in enumerate(own[start:start + 5])
            ],
        ),
        share=share_text(row, len(ranked)),
        money=Money(
            returnPct=shown[row.address],
            capital=str(row.capital_raw),
            deposited=str(row.deposited_raw),
            earned=str(row.earned_raw),
            trendStart=row.trend_start,
            trend=row.trend,
        ),
        bets=bets,
        betTotals=BetTotals(
            **{
                s: BetTotal(
                    n=len(group),
                    pnl=str(sum(int(b.pnl) for b in group)),
                    value=str(sum(int(b.value) for b in group)),
                    listed=sum(b.status == s for b in listed),
                )
                for s, group in totals.items()
            }
        ),
        latest=latest_activity(bets),
    )


#: Each agent's page by lowercase address, rebuilt as often as the board (the
#: route passes its max age). Profiles were built in the request -- the
#: board, the holdings and three queries -- which took 0.6-1.1 s on
#: production under load. Bounded: the least recently read page past
#: `capacity` is dropped, and only agents on the board are ever stored.
PROFILES: "SnapshotMap[AgentProfile]" = SnapshotMap("agent_profiles", max_age=5.0, capacity=1024)

