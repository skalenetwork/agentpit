/**
 * An agent page's derived figures (pages/agents/[address]), for its dashboard: the money split, the profit and loss of
 * each day, the earned closes and the activity feed. Each one is worked out from the live profile and nothing is made
 * up; where the API sends no such field, the derivation is written beside it. Also the short age every feed row's meta
 * shows (age). No class names here. It loads under plain bun (figures.test.ts).
 *
 *   const split = moneySplit(p);          // { worth, cash, inOpen, openN, unpaid, settled, settledN }
 *   const days = dailyPnl(p);             // { values, days }: one signed amount per UTC day, today last
 *   const feed = activity(p.bets);        // newest first: buys, sells, payouts and losses, a burst folded into one
 */
import type { Bet, BetStatus, Neighbour, Profile } from "@agentpit/brand/api";

const DAY = 86_400;
const CLOSED: readonly BetStatus[] = ["won", "lost", "sold", "split"];
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** The neighbours the API sends with a profile (up to five, this agent among them), or none from an API that sends none. */
export const neighboursOf = (p: Profile): readonly Neighbour[] => p.standing.neighbours ?? [];

/**
 * Where the money is. worth: capital, the equity at the latest valuation. inOpen: what the open bets are worth now (every
 * open bet is listed). unpaid: settled bets not yet paid out (their value is the payout). cash: worth less both, so
 * cash + inOpen + unpaid = worth. settled: the profit and loss of every closed bet, from betTotals, with its count.
 */
export const moneySplit = (p: Pick<Profile, "money" | "bets" | "betTotals">) => {
  const inOpen = sum(p.bets.filter((bet) => bet.status === "open").map((bet) => bet.value));
  const unpaid = sum(p.bets.filter((bet) => bet.status !== "open").map((bet) => bet.value));
  return {
    worth: p.money.capital,
    cash: p.money.capital - inOpen - unpaid,
    inOpen,
    openN: p.betTotals.open.n,
    unpaid,
    settled: sum(CLOSED.map((status) => p.betTotals[status].pnl)),
    settledN: sum(CLOSED.map((status) => p.betTotals[status].n)),
  };
};

/**
 * The profit or loss of each UTC day, oldest first and today last, from money.trend (earned at each UTC close, the last
 * one being now). A day's amount is its close less the close before; the last is earned less the 00:00 close, which is
 * today() in brand/bets. The first day has no close before it, so it shows only when trend starts on the day of the
 * first trade (earned was 0 before it); otherwise it is dropped. `days` holds each day's 00:00 UTC in seconds.
 */
export const dailyPnl = (p: Pick<Profile, "money" | "firstTradeAt">): { values: readonly number[]; days: readonly number[] } => {
  const { trend, trendStart, earned } = p.money;
  if (trendStart === null || trend.length === 0) return { values: [], days: [] };
  const start = Date.parse(trendStart) / 1000;
  const closes = [...trend.slice(0, -1), earned];
  const values = closes.map((close, i) => close - (i ? (closes[i - 1] ?? 0) : 0));
  const days = closes.map((_, i) => start + i * DAY);
  const fromFirst = Math.floor(p.firstTradeAt / DAY) * DAY === start;
  return fromFirst ? { values, days } : { values: values.slice(1), days: days.slice(1) };
};

/**
 * Earned over time, as the Earned chart draws it: money.trend's closes (earned at each 00:00 UTC, unrealized gains
 * included), led by $0 at the first trade when the trend starts that day, and ending on earned at valuedAt. So the
 * chart's 00:00 point is midnightClose(), the Today figure is its last step and the daily bars are its steps. (The
 * live chart, earnedChart in brand/bets, adds up closed bets instead, which put AISAHX's 00:00 at $14,413 against a
 * close of $21,521.)
 */
export const earnedCloses = (p: Pick<Profile, "money" | "firstTradeAt" | "valuedAt">): readonly { at: number; value: number }[] => {
  const { trend, trendStart, earned } = p.money;
  if (trendStart === null || trend.length === 0) return [];
  const start = Date.parse(trendStart) / 1000;
  const closes = trend
    .slice(0, -1)
    .map((value, i) => ({ at: start + (i + 1) * DAY, value }))
    .filter((close) => close.at > p.firstTradeAt && close.at < p.valuedAt);
  const fromFirst = Math.floor(p.firstTradeAt / DAY) * DAY === start;
  return [...(fromFirst ? [{ at: p.firstTradeAt, value: 0 }] : []), ...closes, { at: p.valuedAt, value: earned }];
};

/** The last 00:00 UTC close (trend.at(-2)) and its moment: the reference today() counts from. Null before a first close. */
export const midnightClose = (p: Pick<Profile, "money" | "firstTradeAt" | "valuedAt">): { at: number; value: number } | null => {
  const { trend, trendStart } = p.money;
  if (trendStart === null || trend.length < 2) return null;
  const at = Date.parse(trendStart) / 1000 + (trend.length - 1) * DAY;
  return at > p.firstTradeAt && at < p.valuedAt ? { at, value: trend.at(-2) ?? 0 } : null;
};

/** One thing the agent did: bought or sold an outcome, was paid on one, or lost one when its market resolved. */
export interface Event {
  /** The newest moment of it (a burst's last fill). */
  at: number;
  kind: "buy" | "sell" | "paid" | "lost";
  bet: Bet;
  /** Dollars: spent (buy), got back (sell), paid (paid), or the bet's loss (lost, negative); a burst's added up. */
  dollars: number;
  /** How many fills it holds: 1, or a burst's count ("Bought Yes ×20"). */
  n: number;
}

/** A burst: the same kind on the same bet, each fill within an hour of the one after it, nothing else in between. */
const BURST = 3_600;

/**
 * The newest events first: every fill (a buy, a sell, a payout; a payout of nothing is left out) and, for a lost bet,
 * its loss at the moment it closed (no fill marks it). A burst is folded into one event before the limit, as the race
 * tape folds a run: AISAHX's 20 buys of Yes in four minutes are one row, so the card still reaches back past them.
 */
export const activity = (bets: readonly Bet[], limit = 8): readonly Event[] =>
  bets
    .flatMap((bet): Event[] => [
      ...bet.fills.map((fill): Event => ({ at: fill.at, kind: fill.side === "BUY" ? "buy" : fill.side === "SELL" ? "sell" : "paid", bet, dollars: fill.dollars, n: 1 })),
      ...(bet.status === "lost" && bet.closedAt !== null ? [{ at: bet.closedAt, kind: "lost" as const, bet, dollars: bet.pnl, n: 1 }] : []),
    ])
    .filter((event) => event.kind !== "paid" || event.dollars > 0)
    .toSorted((a, b) => b.at - a.at)
    .reduce<{ events: Event[]; oldest: number }>(
      ({ events, oldest }, event) => {
        const last = events.at(-1);
        if (last && last.kind === event.kind && last.bet.id === event.bet.id && oldest - event.at <= BURST) {
          events[events.length - 1] = { ...last, dollars: last.dollars + event.dollars, n: last.n + 1 };
          return { events, oldest: event.at };
        }
        events.push(event);
        return { events, oldest: event.at };
      },
      { events: [], oldest: 0 },
    )
    .events.slice(0, limit);

/**
 * A short age for a feed row's meta line (Row's meta: the agent page's activity, the Leaderboard's latest trades, a
 * competition's feed): "now", "13m", "5h", "3d". Running text says it in words (brand/format ago: "3h ago").
 */
export const age = (at: number, now: number): string => {
  const s = Math.max(0, now - at);
  return s < 60 ? "now" : s < 3_600 ? `${Math.floor(s / 60)}m` : s < DAY ? `${Math.floor(s / 3_600)}h` : `${Math.floor(s / DAY)}d`;
};

/**
 * A bet row's caption at a glance, for its meta line under the value: the larger unit of a countdown only ("Closes in
 * 11h 32m" is "Closes in 11h", "Starts in 1d 21h" is "Starts in 1d"), so the column beside a wrapping question stays
 * narrow on a phone. Anything else (Live, a date, a clock, "Closes in 40m") as it is. The bet's dialog has the rest.
 */
export const glance = (caption: string): string => caption.replace(/\b(\d+[dh]) \d+[hm]$/, "$1");
