/**
 * An agent's derived figures, worked out from its Profile for both its pages (the site's /agents/<address> and the
 * console's /agents/$address), so the two draw the same thing: the Earned chart's closes, its 00:00 UTC close, and the
 * TrendChart's points, reference, axis, tips and words. Pure: no class names, no markup. The site's lib/site/figures
 * re-exports these beside its own.
 *
 *   const earned = earnedTrend(p);   // { shown, points, reference, axis, tips, label }: a TrendChart's props
 */
import type { BetStatus, Profile } from "./api";
import { today } from "./bets";
import type { TrendPoint, TrendReference } from "./chart";
import { shortDay, signedDollars } from "./format";

const DAY = 86_400;
const day = (at: number) => shortDay(new Date(at * 1000));

type Earned = Pick<Profile, "money" | "firstTradeAt" | "valuedAt">;

/**
 * Earned over time, as the Earned chart draws it: money.trend's closes (earned at each 00:00 UTC, unrealized gains
 * included), led by $0 at the first trade when the trend starts that day, and ending on earned at valuedAt. So the
 * chart's 00:00 point is midnightClose(), the Today figure is its last step and the daily bars are its steps. (The
 * console's old live chart, earnedChart in brand/bets, adds up closed bets instead, which put AISAHX's 00:00 at $14,413
 * against a close of $21,521.)
 */
export const earnedCloses = (p: Earned): readonly TrendPoint[] => {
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
export const midnightClose = (p: Earned): { at: number; value: number } | null => {
  const { trend, trendStart } = p.money;
  if (trendStart === null || trend.length < 2) return null;
  const at = Date.parse(trendStart) / 1000 + (trend.length - 1) * DAY;
  return at > p.firstTradeAt && at < p.valuedAt ? { at, value: trend.at(-2) ?? 0 } : null;
};

/** The Earned card's TrendChart (tone signed), from a profile. */
export interface EarnedTrend {
  /** Worth a chart: three points or more and a dollar or more earned or lost. Otherwise the page leaves the card out. */
  readonly shown: boolean;
  /** Earned at each 00:00 UTC close, then now (earnedCloses). */
  readonly points: readonly TrendPoint[];
  /** The last 00:00 UTC close, dashed and labelled ("00:00 UTC · +$21,521"), when today moved by a dollar or more. */
  readonly reference?: TrendReference;
  /** The first day and "Now", with the day halfway between them once the series spans two days. */
  readonly axis: readonly string[];
  /** One per point: its day, or "Now" for the last, and what was earned by then ("Nov 21 · +$43,374"). */
  readonly tips: readonly string[];
  /** The chart in words, for screen readers. */
  readonly label: string;
}

/** The Earned chart: its points, its reference, its axis, its tips and its words (the TrendChart's props but id, tone, live and floor). */
export const earnedTrend = (p: Earned): EarnedTrend => {
  const points = earnedCloses(p);
  const close = midnightClose(p);
  const reference = close && Math.round(today(p.money)) !== 0 ? { at: close.at, label: `00:00 UTC · ${signedDollars(close.value)}` } : undefined;
  const [first, last] = [points[0], points.at(-1)];
  return {
    shown: points.length >= 3 && Math.abs(p.money.earned) >= 1,
    points,
    reference,
    axis: first && last ? (last.at - first.at >= 2 * DAY ? [day(first.at), day((first.at + last.at) / 2), "Now"] : [day(first.at), "Now"]) : [],
    tips: points.map((point, i) => `${i === points.length - 1 ? "Now" : day(point.at)} · ${signedDollars(point.value)}`),
    label: first ? `Earned at each 00:00 UTC close from ${signedDollars(first.value)} on ${day(first.at)} to ${signedDollars(p.money.earned)} now` : "",
  };
};

const CLOSED: readonly BetStatus[] = ["won", "lost", "sold", "split"];
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/**
 * Where the money is. worth: capital, the equity at the latest valuation. inOpen: what the open bets are worth now (every
 * open bet is listed). unpaid: settled bets not yet paid out (their value is the payout). cash: worth less both, so
 * cash + inOpen + unpaid = worth. settled: the profit and loss of every closed bet, from betTotals, with its count.
 */
export const moneySplit = (p: Pick<Profile, "money" | "bets" | "betTotals">) => {
  // From the totals when the API sends them (a trimmed profile lists only a few bets), else from the bets listed.
  const worth = (statuses: readonly BetStatus[]) => {
    const totals = statuses.map((status) => p.betTotals[status].value);
    return totals.every((value) => value !== undefined)
      ? sum(totals as number[])
      : sum(p.bets.filter((bet) => statuses.includes(bet.status)).map((bet) => bet.value));
  };
  const inOpen = worth(["open"]);
  const unpaid = worth(CLOSED);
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
 * A bet row's caption at a glance, for its meta line under the value: the larger unit of a countdown only ("Closes in
 * 11h 32m" is "Closes in 11h", "Starts in 1d 21h" is "Starts in 1d"), so the column beside a wrapping question stays
 * narrow on a phone. Anything else (Live, a date, a clock, "Closes in 40m") as it is. The bet's dialog has the rest.
 */
export const glance = (caption: string): string => caption.replace(/\b(\d+[dh]) \d+[hm]$/, "$1");
