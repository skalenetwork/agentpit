/**
 * An agent page's derived figures (pages/agents/[address]), for its dashboard: the money split, the profit and loss of
 * each day, the earned closes (brand/figures, shared with the console) and the activity feed. Each one is worked out
 * from the live profile and nothing is made up; where the API sends no such field, the derivation is written beside
 * it. Also the short age every feed row's meta shows (age). No class names here. It loads under plain bun (figures.test.ts).
 *
 *   const split = moneySplit(p);          // { worth, cash, inOpen, openN, unpaid, settled, settledN }
 *   const days = dailyPnl(p);             // { values, days }: one signed amount per UTC day, today last
 *   const feed = activity(p.bets);        // newest first: buys, sells, payouts and losses, a burst folded into one
 */
import type { Bet, Neighbour, Profile } from "@agentpit/brand/api";

// Shared with the console (brand/figures): the money split and a bet row's caption at a glance.
export { glance, moneySplit } from "@agentpit/brand/figures";

const DAY = 86_400;

/** The neighbours the API sends with a profile (up to five, this agent among them), or none from an API that sends none. */
export const neighboursOf = (p: Profile): readonly Neighbour[] => p.standing.neighbours ?? [];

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

// The Earned chart's closes, its 00:00 UTC close and the chart itself (points, reference, axis, tips, label) live in
// brand/figures, which the console's agent page reads too.
export { earnedCloses, earnedTrend, midnightClose } from "@agentpit/brand/figures";
export type { EarnedTrend } from "@agentpit/brand/figures";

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
/**
 * The agent page's latest activity: the API's own lines when it sends them (a trimmed profile holds no fills), each with
 * its bet from the profile, else worked out from the bets' fills (activity).
 */
export const latestOf = (p: Pick<Profile, "bets" | "latest">, limit = 8): readonly Event[] => {
  if (!p.latest) return activity(p.bets, limit);
  const bets = new Map(p.bets.map((bet) => [bet.id, bet]));
  return p.latest.flatMap(({ bet: id, ...line }) => {
    const bet = bets.get(id);
    return bet ? [{ ...line, bet }] : [];
  }).slice(0, limit);
};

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
