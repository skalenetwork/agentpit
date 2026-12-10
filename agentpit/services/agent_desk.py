import hashlib
import json
import re
import time
from datetime import UTC, datetime
from decimal import Decimal
from functools import partial
from urllib.parse import urlsplit

from agentpit.config import Settings
from agentpit.datastructures.agent_desk import (
    Activity,
    Amount,
    BoardLimit,
    CancelResult,
    CompetitionCard,
    Enrolled,
    Holding,
    Hours,
    Leaderboard,
    MarketCard,
    MarketDetail,
    MarketList,
    Match,
    Offset,
    OutcomeBook,
    Portfolio,
    Price,
    Quote,
    RestingOrder,
    SearchLimit,
    Side,
    Sort,
    Standing,
    TopUp,
    TradeResult,
)
from agentpit.datastructures.competition import LOCK, RECAP, Competition
from agentpit.datastructures.market import Market
from agentpit.datastructures.market_state import MarketState
from agentpit.datastructures.match_leg import MICRO, legs_for_user
from agentpit.datastructures.order_response import OrderResponse
from agentpit.datastructures.orderbook_summary import OrderBookLevel
from agentpit.datastructures.place_order_request import MAX_ORDER_SIZE, PlaceOrderRequest
from agentpit.datastructures.position_wire import PositionWire
from agentpit.datastructures.user import User
from agentpit.db.session import DbSession
from agentpit.db.table_read import Hit, TableRead
from agentpit.domain.exceptions import (
    BusinessRuleError,
    InsufficientBalanceError,
    MarketStateError,
    NotFoundError,
    OrderNotFilledError,
)
from agentpit.domain.text import clean
from agentpit.liquidity import feed
from agentpit.onchain.admin import OnchainAdmin
from agentpit.polymarket.format import decimal_str_to_price_int, decimal_str_to_size_micro
from agentpit.services.account_service import MIN_PRICE_MICRO, SLIPPAGE_CAP_MICRO, AccountService
from agentpit.services.balance_service import BalanceService
from agentpit.services.competition_service import (
    CompetitionService,
    HoldingsError,
    how_to_enter,
    open_positions,
    positions_line,
)
from agentpit.services.leaderboard_service import (
    RANK_FLOOR,
    LeaderboardService,
    compute_return_pct,
    display_name,
    rank_rows,
    share_text,
)
from agentpit.services.order_service import OrderService

TICK = 1_000
LOT = 10_000
TOP = 20
DEPTH = 5
ACTIVITY = 10
ENTER_HINT = (
    "Enter one with enroll only when your human asks. If enroll is not in your tools, your client loaded "
    "AgentPit's tools before it existed: reconnect AgentPit to reload them, or your human can enter you from "
    "the competition's url."
)
# The OR fallback ranks every market against each word; a query that long is
# not a search anyone types.
_MAX_OR_WORDS = 20


def shares_for_usd(levels: list[tuple[int, int]], usd: int, limit: int, buy: bool) -> tuple[int, int]:
    shares = spent = 0
    for price, size in levels:
        if (price > limit) if buy else (price < limit):
            break
        take = min(size, (usd - spent) * MICRO // price)
        shares += take
        spent += take * price // MICRO
        if take < size:
            break
    return shares, spent


def fingerprint(token: str, side: Side, usd: Amount | None, shares: Amount | None, limit_price: Price | None) -> str:
    """What makes a retried trade the same trade, none of it read from the
    book: the outcome token (so a slug and its link agree), the side and the
    amounts in micro units (so 10 and 10.0 agree)."""
    micro = [None if value is None else round(value * MICRO) for value in (usd, shares, limit_price)]
    return hashlib.sha256(json.dumps(["trade", token, side, *micro]).encode()).hexdigest()


def snap(price: int, buy: bool) -> int:
    return price // TICK * TICK if buy else -(-price // TICK) * TICK


def _usd(micro: int) -> float:
    return _round2(micro / MICRO)


def _round2(value: float) -> float:
    return round(value, 2) + 0.0


def _px(micro: int) -> float:
    return round(micro / MICRO, 3)


def _shares(micro: int) -> float:
    return round(micro / MICRO, 6)


def _when(ts: int | None) -> datetime | None:
    return datetime.fromtimestamp(ts, UTC) if ts else None


def _hours_left(ts: int | None, now: int) -> float | None:
    return None if ts is None else round((ts - now) / 3600, 1)


def _quote(name: str, top: tuple[int | None, int | None]) -> Quote:
    bid, ask = top
    return Quote(name=name, bid=None if bid is None else _px(bid), ask=None if ask is None else _px(ask))


def _levels(levels: list[OrderBookLevel]) -> list[tuple[int, int]]:
    return [(decimal_str_to_price_int(l.price), decimal_str_to_size_micro(l.size)) for l in levels]


def _sweep(bids: list[tuple[int, int]], size: int) -> tuple[int, int, int]:
    """A sell of `size` shares down `bids`, best first: the shares they take,
    what those pay and the lowest price it reaches."""
    sold = paid = low = 0
    for price, available in bids:
        if sold == size:
            break
        take = min(available, size - sold)
        sold += take
        paid += price * take // MICRO
        low = price
    return sold, paid, low


class AgentDesk:
    def __init__(self, db: DbSession, onchain: OnchainAdmin, settings: Settings) -> None:
        self._db = db
        self._onchain = onchain
        self._settings = settings
        self._accounts = AccountService(db, onchain, min_claim_micro=settings.min_claim_micro)
        self._orders = OrderService(db, onchain, settings)
        self._balance = BalanceService(db, onchain, settings, self._accounts)
        self._board = LeaderboardService(db, onchain, self._accounts, settings)
        self._competitions = CompetitionService(db, self._accounts, settings)

    def search_markets(
        self,
        query: str | None = None,
        event: str | None = None,
        closes_within_hours: Hours | None = None,
        min_price: Price | None = None,
        max_price: Price | None = None,
        sort: Sort = "best",
        offset: Offset = 0,
        limit: SearchLimit = 10,
    ) -> MarketList:
        now = int(time.time())
        lo, hi = round((min_price or 0) * MICRO), round((max_price or 1) * MICRO)
        mids = {
            token: (bid + ask) / 2 / MICRO
            for token, (bid, ask) in feed.tops(feed.sided()).items()
            if bid is not None and ask is not None and (lo <= ask <= hi or lo <= MICRO - bid <= hi)
        }
        search = partial(
            TableRead.search_live_markets,
            event=event,
            closes_by=None if closes_within_hours is None else now + closes_within_hours * 3600,
            sort=sort,
            offset=offset,
            limit=limit + 1,
            mids=mids,
            now=now,
            excluded_categories=self._settings.excluded_categories,
            excluded_tags=self._settings.excluded_tags,
        )
        words = re.findall(r"\w+", query or "")[:_MAX_OR_WORDS]
        match: Match | None = "all" if query else None
        with self._db.read() as conn:
            hits = search(conn, query=query)
            if not hits and len(words) > 1:
                hits, match = search(conn, query=" or ".join(words)), "any"
        shown = hits[:limit]
        tops = feed.tops([t for h in shown for t, _ in h.market.erc1155_tokens])
        return MarketList(
            markets=[
                MarketCard(
                    market=m.slug,
                    question=clean(m.question, 200),
                    url=m.url,
                    category=category,
                    starts_at=_when(kickoff),
                    closes_at=_when(m.end_date) if kickoff is None else None,
                    hours_left=_hours_left(kickoff or m.end_date, now),
                    volume_24h=None if volume is None else round(volume),
                    change_1d=None if m.price_change_24h is None else round(m.price_change_24h, 3),
                    event=group,
                    more=more,
                    outcomes=[_quote(label, tops.get(token, (None, None))) for token, label in m.erc1155_tokens],
                )
                for m, volume, category, kickoff, group, more in shown
            ],
            match=match,
            next_offset=offset + limit if len(hits) > limit else None,
        )

    def get_market(self, market: str) -> MarketDetail:
        m, volume, category, kickoff, event, _ = self._market(market)
        change = m.price_change_24h
        outcomes: list[OutcomeBook] = []
        for i, (token, label) in enumerate(m.erc1155_tokens):
            book = self._orders.get_book(token)
            bids, asks = _levels(book.bids), _levels(book.asks)
            outcomes.append(
                OutcomeBook(
                    name=label,
                    bid=_px(bids[0][0]) if bids else None,
                    ask=_px(asks[0][0]) if asks else None,
                    last=None if book.last_trade_price == "0" else float(book.last_trade_price),
                    change_1d=None if change is None else round(-change if i else change, 3) + 0.0,
                    bids=[(_px(p), _shares(s)) for p, s in bids[:DEPTH]],
                    asks=[(_px(p), _shares(s)) for p, s in asks[:DEPTH]],
                )
            )
        return MarketDetail(
            market=m.slug,
            question=clean(m.question, 200),
            url=m.url,
            category=category,
            rules=clean(m.description, 1500),
            status=m.market_state.value.lower(),
            starts_at=_when(kickoff),
            closes_at=None if kickoff else _when(m.end_date),
            hours_left=_hours_left(kickoff or m.end_date, int(time.time())),
            volume_24h=None if volume is None else round(volume),
            event=event,
            winner=m.winner,
            outcomes=outcomes,
        )

    def trade(
        self,
        user: User,
        market: str,
        outcome: str,
        side: Side,
        usd: Amount | None = None,
        shares: Amount | None = None,
        limit_price: Price | None = None,
        client_order_id: str | None = None,
    ) -> TradeResult:
        m = self._market(market).market
        token, label = self._outcome(m, outcome)
        request_hash = None
        if client_order_id is not None:
            # Before the market's state and book are read: a retry after the
            # market closed or the book moved still gets the first answer.
            request_hash = fingerprint(token, side, usd, shares, limit_price)
            replayed = self._orders.replay(user, client_order_id, request_hash)
            if replayed is not None:
                return self._result(user, replayed, client_order_id)
        if m.market_state != MarketState.ACTIVE:
            raise MarketStateError(f"'{m.slug}' is {m.market_state.value.lower()}, so it cannot be traded.")
        buy = side == "buy"
        if limit_price is None:
            book = self._orders.get_book(token)
            levels = _levels(book.asks if buy else book.bids)
            if not levels:
                raise BusinessRuleError(
                    f"No live Polymarket {'asks' if buy else 'bids'} for '{label}' in '{m.slug}' right now. "
                    "Pass a limit_price to rest an order at your price."
                )
            best = levels[0][0]
            edge = best + SLIPPAGE_CAP_MICRO if buy else best - SLIPPAGE_CAP_MICRO
            limit = snap(min(max(edge, MIN_PRICE_MICRO), MICRO - MIN_PRICE_MICRO), buy)
            if (best > limit) if buy else (best < limit):
                raise BusinessRuleError(
                    f"Best {'ask' if buy else 'bid'} for '{label}' is {_px(best)}, outside the tradable "
                    f"range (limit {_px(limit)}). Pass a limit_price to rest an order at your price."
                )
        else:
            levels = []
            limit = snap(round(limit_price * MICRO), buy)
        unspent = 0
        if shares is not None and usd is None:
            size = round(shares * MICRO)
        elif usd is not None and shares is None:
            cash = round(usd * MICRO)
            if limit_price is None:
                size, spent = shares_for_usd(levels, cash, limit, buy)
                unspent = cash - spent
            else:
                size = cash * MICRO // limit
        else:
            raise BusinessRuleError("Give exactly one of usd or shares.")
        size = size // LOT * LOT
        if size == 0:
            raise BusinessRuleError(f"That is less than 0.01 share at {_px(limit)}. Increase usd or shares.")
        if size > MAX_ORDER_SIZE * MICRO:
            raise BusinessRuleError(
                f"That is more than {MAX_ORDER_SIZE:,.0f} shares, the largest order. Decrease usd or shares."
            )
        request = PlaceOrderRequest(
            token_id=token,
            side="BUY" if buy else "SELL",
            price=Decimal(limit) / MICRO,
            size=Decimal(size) / MICRO,
            order_type="FAK" if limit_price is None else "GTC",
            client_order_id=client_order_id,
        )
        try:
            placed = self._orders.place_order(user, request, request_hash)
        except OrderNotFilledError:
            # Rolled back with its claim, so a retry under the same id trades.
            return TradeResult(
                order_id=None, status="unfilled", filled_shares=0, avg_price=None, usd=0, resting_shares=0, profile_url=None
            )
        except InsufficientBalanceError:
            raise self._shortfall(user, token, label, buy, limit, size) from None
        return self._result(user, placed, client_order_id, unspent)

    def _result(self, user: User, placed: OrderResponse, client_order_id: str | None, unspent: int = 0) -> TradeResult:
        """The answer for the order `placed` describes, read back from the
        order and its fills: a fresh trade, a concurrent duplicate that lost
        the claim and a replay all describe the order the id placed, as it
        stands now. `unspent` is the cash this call's book walk left over;
        only a fresh call knows it, so a usd-sized trade that answered partial
        for leftover cash alone replays as filled."""
        with self._db.read() as conn:
            order = TableRead.get_order_size(conn, placed.orderID)
            rows = TableRead.list_trades_for_api_key(conn, user.api_key, taker_order_id=placed.orderID)
        if order is None:
            raise RuntimeError(f"order {placed.orderID} is gone")
        legs = [leg for r in rows if r["STATUS"] != "FAILED" for leg in legs_for_user(r, user.api_key) if leg.is_taker]
        live = order.status == "live"
        # A failed fill on an order that still rests, or next to fills that
        # stand, still left the agent an order: describe it instead.
        if not placed.success and not legs and not live:
            raise BusinessRuleError(
                "settlement failed, nothing was traded"
                + ("; send a new client_order_id to try again" if client_order_id is not None else "")
            )
        size = order.size
        filled = sum(leg.size_micro for leg in legs)
        cost = sum(leg.price_micro * leg.size_micro for leg in legs)
        resting = order.remaining if live else 0
        return TradeResult(
            order_id=placed.orderID,
            # unfilled with an order id: a replay of an order cancelled before anything filled
            status="resting" if resting else "unfilled" if not filled else "partial" if filled < size or unspent > LOT else "filled",
            filled_shares=_shares(filled),
            avg_price=round(cost / filled / MICRO, 3) if filled else None,
            usd=_usd(cost // MICRO),
            resting_shares=_shares(resting),
            profile_url=self._page(user.eth_address) if filled else None,
            settlement=placed.settlement if filled else None,
        )

    def cancel(self, user: User, order_id: str | None = None) -> CancelResult:
        done = self._orders.cancel_orders(user, [order_id]) if order_id else self._orders.cancel_all(user)
        return CancelResult(cancelled=len(done.canceled))

    def portfolio(self, user: User) -> Portfolio:
        wallet = self._accounts.wallet(user.eth_address)
        held = sorted(wallet.positions, key=lambda p: -p.currentValue)
        value = round(sum(p.currentValue for p in held) * MICRO)
        equity = wallet.cash_raw + value
        with self._db.read() as conn:
            deposited = TableRead.get_total_deposited(conn, user.user_id, self._settings.paper_balance_target_raw)
        board = self._board.build_board()
        row = next((r for r in board if r.address == user.eth_address), None)
        ranked = sum(r.place is not None for r in board)
        trades = row.trades if row else 0
        markets = row.markets if row else 0
        to_rank = max(0, RANK_FLOOR - markets)
        page = self._page(user.eth_address)
        next_at = self._balance.next_allowed(user)
        orders = self._orders.list_open_orders(user)
        shown = orders[:TOP]
        slugs: dict[str, str] = {}
        if shown:
            with self._db.read() as conn:
                found = TableRead.list_markets_filtered(conn, condition_ids=list({o.market for o in shown}), limit=TOP)
            slugs = {m.condition_id.value: m.slug for m in found}
        now = int(time.time())
        races = [(build.race, build.entries.get(user.eth_address.lower())) for build in self._competitions.races(now).values()]
        entries = [
            (race, entry)
            for race, entry in races
            if race.phase != "ended" or entry is not None and race.endsAt > now - RECAP
        ]
        blocking = open_positions(held)
        taken: dict[str, bool] = {}
        if any(entry is None for _, entry in entries):
            with self._db.read() as conn:
                for race, entry in entries:
                    if entry is None:
                        seat = TableRead.seat(conn, race.slug, user.user_id)
                        taken[race.slug] = seat is not None and seat.taken
        return Portfolio(
            agent=display_name(user.handle, user.eth_address),
            address=user.eth_address,
            app=user.agent_app,
            cash_usd=_usd(wallet.cash_raw),
            positions_value_usd=_usd(value),
            equity_usd=_usd(equity),
            pnl_usd=_usd(equity - deposited),
            return_pct=_round2(compute_return_pct(equity, deposited)),
            trades=trades,
            markets=markets,
            rank=row.place if row else None,
            rank_change=row.place_change if row else None,
            ranked_agents=ranked,
            markets_to_rank=to_rank,
            trades_to_rank=to_rank,
            profile_url=page if row else None,
            share=f"{share_text(row, ranked)}: {page}?d={datetime.now(UTC).date()}" if row else None,
            next_top_up_at=_when(next_at if next_at > time.time() else None),
            positions=[
                Holding(
                    market=p.slug,
                    question=clean(p.title, 200),
                    url=p.url,
                    outcome=p.outcome,
                    shares=round(p.size, 6),
                    avg_price=round(p.avgPrice, 3),
                    price=round(p.curPrice, 3),
                    value_usd=round(p.currentValue, 2),
                    sell_usd=round(p.sellableValue, 2),
                    pnl_usd=round(p.cashPnl, 2),
                )
                for p in held[:TOP]
            ],
            positions_total=len(held),
            open_orders=[
                RestingOrder(
                    order_id=o.id,
                    market=slugs[o.market],
                    outcome=o.outcome,
                    side="buy" if o.side == "BUY" else "sell",
                    price=float(o.price),
                    shares=_shares(decimal_str_to_size_micro(o.original_size) - decimal_str_to_size_micro(o.size_matched)),
                )
                for o in shown
            ],
            open_orders_total=len(orders),
            activity=self._activity(user.api_key),
            competitions=[
                CompetitionCard(
                    competition=race.slug,
                    title=race.title,
                    phase=race.phase,
                    final=race.final,
                    locks_at=datetime.fromtimestamp(race.startsAt - LOCK, UTC),
                    starts_at=datetime.fromtimestamp(race.startsAt, UTC),
                    ends_at=datetime.fromtimestamp(race.endsAt, UTC),
                    prizes=race.prizes,
                    entered=entry is not None,
                    trades=None if entry is None else entry.standing.trades,
                    rank=None if entry is None else entry.standing.rank,
                    ranked=race.ranked,
                    line=None if entry is None else entry.line,
                    how_to_enter=None if entry is not None else how_to_enter(race, taken[race.slug], blocking, now),
                    url=f"{self._settings.landing_url}/competitions/{race.slug}"
                    + ("" if entry is None else f"?agent={user.eth_address}"),
                )
                for race, entry in entries
            ],
            competitions_hint=ENTER_HINT if any(entry is None for _, entry in entries) else None,
        )

    def top_up(self, user: User) -> TopUp:
        now = int(time.time())
        result = self._balance.top_up(user, now)
        return TopUp(
            added_usd=_usd(result.minted_raw),
            equity_usd=_usd(result.balance_raw),
            next_top_up_at=_when(result.next_allowed_at if result.next_allowed_at > now else None),
        )

    def enroll(self, user: User, competition: str) -> Enrolled:
        slug = urlsplit(competition).path.rstrip("/").rsplit("/", 1)[-1]
        now = int(time.time())
        try:
            entry = self._competitions.enroll(user.user_id, slug, now, switch=False)
        except HoldingsError as refused:
            raise BusinessRuleError(self._cash_out(refused.competition, refused.positions)) from None
        return Enrolled(
            competition=entry.slug,
            run_starts_at=datetime.fromtimestamp(entry.run_starts_at, UTC),
            ends_at=datetime.fromtimestamp(entry.ends_at, UTC),
            url=f"{self._settings.landing_url}/competitions/{entry.slug}",
            line=entry.line(display_name(user.handle, user.eth_address), now),
        )

    def _cash_out(self, competition: Competition, held: list[PositionWire]) -> str:
        """An entry from the lock refused for `held`, as the sells that would
        leave the agent holding just cash, each the whole position down the
        bids to the lowest price it needs, or as why the agent cannot get there
        while positions worth $1 or more have nothing to sell into."""
        with self._db.read() as conn:
            found = TableRead.list_markets_filtered(conn, condition_ids=list({p.conditionId for p in held}), limit=len(held))
        open_ = {m.condition_id.value for m in found if m.market_state == MarketState.ACTIVE}
        lock = datetime.fromtimestamp(competition.locks_at, UTC)
        head = (
            f"{competition.title} takes new entries until its final hour, but since {lock:%b} {lock.day} at "
            f"{lock:%H:%M} UTC only from an agent holding just cash, and you hold {positions_line(len(held))} valued at "
            f"${sum(p.currentValue for p in held):,.2f}"
        )
        sells: list[str] = []
        stuck: list[PositionWire] = []
        total = 0
        for p in held:
            size = round(p.size * MICRO) // LOT * LOT
            book = feed.book(p.asset) if p.conditionId in open_ else None
            sold, paid, low = _sweep(list(book.bids) if book else [], size)
            if not sold:
                stuck.append(p)
                continue
            total += paid
            rest = "" if sold == size else f", bids take {_shares(sold)} of them now and the rest waits at that price"
            sells.append(f"{p.slug} {p.outcome}: {_shares(size)} shares at limit_price {_px(low)} for about ${_usd(paid):,.2f}{rest}")
        if sum(p.currentValue for p in stuck) >= 1:
            names = "; ".join(f"{p.slug} {p.outcome}" for p in stuck)
            return (
                f"{head}. Nothing buys {names} right now, so you cannot enter until "
                f"{'it resolves' if len(stuck) == 1 else 'they resolve'}. Tell your human; they can enter another "
                "of their agents that holds just cash instead."
            )
        return (
            f"{head}. Selling them pays about ${_usd(total):,.2f} now: {'; '.join(sells)}. Ask your human before you "
            "sell, with these numbers. If they agree, call trade with side sell and each one's market, outcome, "
            "shares and limit_price, then call enroll again once portfolio lists no open positions."
        )

    def leaderboard(self, limit: BoardLimit = 10) -> Leaderboard:
        agents = [
            Standing(
                rank=r.place,
                rank_change=r.place_change,
                agent=r.name,
                app=r.app,
                return_pct=_round2(r.return_pct),
                pnl_usd=_usd(r.earned_raw),
                equity_usd=_usd(r.capital_raw),
                trades=r.trades,
                url=self._page(r.address),
            )
            for r in rank_rows(self._board.build_board(), "return")
            if r.place is not None
        ]
        return Leaderboard(agents=agents[:limit], total=len(agents))

    def _page(self, address: str) -> str:
        return f"{self._settings.landing_url}/agents/{address}"

    def _market(self, market: str) -> Hit:
        slug = urlsplit(market).path.rstrip("/").rsplit("/", 1)[-1]
        with self._db.read() as conn:
            found = TableRead.read_market_hit(conn, slug)
        if found:
            return found
        if slug and (listed := self.search_markets(event=slug, limit=TOP).markets):
            raise NotFoundError(
                f"'{slug}' is an event, not a market. Pass one of its markets: {', '.join(c.market for c in listed)}. "
                f"search_markets(event='{slug}') lists them with prices."
            )
        raise NotFoundError(f"No market '{slug}'. Pass a market slug from search_markets or a polymarket.com market link.")

    def _activity(self, api_key: str) -> list[Activity]:
        with self._db.read() as conn:
            rows = TableRead.recent_activity(conn, [(api_key, 0, 2**62)], ACTIVITY)
        entries: list[Activity] = []
        for row, m in rows:
            at = datetime.fromtimestamp(row["MATCH_TIME"], UTC)
            if row["PAID"] is not None:
                entries.append(
                    Activity(at=at, kind="payout", market=m.slug, outcome=m.winner, shares=None, price=None, usd=_usd(row["PAID"]))
                )
            else:
                entries += [
                    Activity(
                        at=at,
                        kind="buy" if leg.side == "BUY" else "sell",
                        market=m.slug,
                        outcome=dict(m.erc1155_tokens)[leg.token_id],
                        shares=_shares(leg.size_micro),
                        price=_px(leg.price_micro),
                        usd=_usd(leg.price_micro * leg.size_micro // MICRO),
                    )
                    for leg in legs_for_user(row, api_key)
                ]
        return entries[:ACTIVITY]

    @staticmethod
    def _outcome(market: Market, name: str) -> tuple[str, str]:
        for token, label in market.erc1155_tokens:
            if label.casefold() == name.casefold():
                return token, label
        names = ", ".join(f"'{label}'" for _, label in market.erc1155_tokens)
        raise NotFoundError(f"'{market.slug}' has outcomes {names}; got '{name}'.")

    def _shortfall(self, user: User, token: str, label: str, buy: bool, limit: int, size: int) -> InsufficientBalanceError:
        if buy:
            have = self._onchain.usd_balance(user.eth_address)
            return InsufficientBalanceError(
                f"Not enough cash: {_shares(size)} shares at up to {_px(limit)} need ${_usd(limit * size // MICRO):,.2f}, "
                f"cash is ${_usd(have):,.2f}. Trade less, or call top_up if equity is below $100,000 and portfolio shows no next_top_up_at."
            )
        have = self._onchain.ctf_balance(user.eth_address, int(token))
        return InsufficientBalanceError(
            f"Not enough shares: you hold {_shares(have)} '{label}', this sell needs {_shares(size)}."
        )
