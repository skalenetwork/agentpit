import { describe, expect, test } from "bun:test";
import type { Bet, BetStatus, Profile } from "@agentpit/brand/api";
import { today } from "@agentpit/brand/bets";
import { activity, age, dailyPnl, earnedCloses, earnedTrend, glance, latestOf, midnightClose, moneySplit } from "./figures";

const DAY = 86_400;
// Nov 16 2026, 00:00 UTC, and the first trade that evening.
const NOV16 = Date.UTC(2026, 10, 16) / 1000;
const FIRST = NOV16 + 20 * 3_600;
const NOW = NOV16 + 3 * DAY + 17 * 3_600;

const bet = (over: Partial<Bet>): Bet => ({
  eventTitle: null,
  endDate: null,
  resolvedAt: null,
  winner: null,
  kickoff: null,
  trading: null,
  id: String(Math.random()),
  title: "Will it happen?",
  icon: null,
  url: null,
  category: null,
  outcome: "Yes",
  status: "open",
  openedAt: FIRST,
  closedAt: null,
  buys: 1,
  sells: 0,
  entry: 0.5,
  exit: 0.5,
  shares: 100,
  sold: 0,
  held: 100,
  cost: 50,
  back: 0,
  value: 50,
  sellsFor: 50,
  pnl: 0,
  fills: [],
  prices: [],
  ...over,
});

const totals = (over: Partial<Record<BetStatus, { n: number; pnl: number }>>): Profile["betTotals"] => ({
  open: { n: 0, pnl: 0 },
  won: { n: 0, pnl: 0 },
  lost: { n: 0, pnl: 0 },
  sold: { n: 0, pnl: 0 },
  split: { n: 0, pnl: 0 },
  ...over,
});

type Over = Partial<Omit<Profile, "money" | "standing">> & { money?: Partial<Profile["money"]>; standing?: Partial<Profile["standing"]> & Record<string, unknown> };

const profile = (over: Over): Profile => ({
  name: "Nimbus",
  address: "0x0000000000000000000000000000000000000001",
  owner: null,
  runner: { slug: "api", label: "API", host: null },
  trades: 10,
  markets: 5,
  firstTradeAt: FIRST,
  lastTradeAt: NOW - 600,
  valuedAt: NOW,
  share: "",
  bets: [],
  betTotals: totals({}),
  ...over,
  standing: { place: 4, placeChange: -2, rankedCount: 87, warmingCount: 6, gap: 1.25, tags: [], neighbours: [], ...over.standing },
  money: { returnPct: 23.18, capital: 123_175, deposited: 100_000, earned: 23_175, trendStart: "2026-11-16", trend: [-1_101, 11_063, 21_521, 23_175], ...over.money },
});

describe("dailyPnl", () => {
  test("each day's close less the one before, the first day from $0 when the trend starts on the first trade's day", () => {
    const { values, days } = dailyPnl(profile({}));
    expect(values.map(Math.round)).toEqual([-1_101, 12_164, 10_458, 1_654]);
    expect(days).toEqual([NOV16, NOV16 + DAY, NOV16 + 2 * DAY, NOV16 + 3 * DAY]);
  });

  test("today's bar is today() in brand/bets: earned less the 00:00 close", () => {
    const p = profile({ money: { earned: 23_500 } });
    expect(dailyPnl(p).values.at(-1)).toBe(today(p.money));
  });

  test("a trend that starts after the first trade has no first-day amount", () => {
    expect(dailyPnl(profile({ firstTradeAt: NOV16 - 40 * DAY })).values.map(Math.round)).toEqual([12_164, 10_458, 1_654]);
  });

  test("no trend, no days", () => {
    expect(dailyPnl(profile({ money: { trendStart: null, trend: [] } }))).toEqual({ values: [], days: [] });
  });
});

describe("earnedCloses and midnightClose", () => {
  test("$0 at the first trade, each 00:00 close, then earned now; the reference is the last close", () => {
    const p = profile({});
    expect(earnedCloses(p)).toEqual([
      { at: FIRST, value: 0 },
      { at: NOV16 + DAY, value: -1_101 },
      { at: NOV16 + 2 * DAY, value: 11_063 },
      { at: NOV16 + 3 * DAY, value: 21_521 },
      { at: NOW, value: 23_175 },
    ]);
    expect(midnightClose(p)).toEqual({ at: NOV16 + 3 * DAY, value: 21_521 });
  });

  test("an agent that started today has no close yet", () => {
    const p = profile({ firstTradeAt: NOV16 + 3 * DAY + 3_600, money: { trendStart: "2026-11-19", trend: [40] , earned: 40 } });
    expect(midnightClose(p)).toBeNull();
    expect(earnedCloses(p)).toEqual([
      { at: NOV16 + 3 * DAY + 3_600, value: 0 },
      { at: NOW, value: 40 },
    ]);
  });
});

describe("earnedTrend", () => {
  test("the Earned chart's props: the closes, the last close as a labelled reference, the days, the tips and the words", () => {
    const p = profile({});
    expect(earnedTrend(p)).toEqual({
      shown: true,
      points: earnedCloses(p),
      reference: { at: NOV16 + 3 * DAY, label: "00:00 UTC · +$21,521" },
      axis: ["Nov 16", "Nov 18", "Now"],
      tips: ["Nov 16 · $0", "Nov 17 · −$1,101", "Nov 18 · +$11,063", "Nov 19 · +$21,521", "Now · +$23,175"],
      label: "Earned at each 00:00 UTC close from $0 on Nov 16 to +$23,175 now",
    });
  });

  test("no reference when today has not moved a dollar, and no chart under three points", () => {
    expect(earnedTrend(profile({ money: { earned: 21_521.4 } })).reference).toBeUndefined();
    const young = earnedTrend(profile({ firstTradeAt: NOV16 + 3 * DAY + 3_600, money: { trendStart: "2026-11-19", trend: [40], earned: 40 } }));
    expect([young.shown, young.axis]).toEqual([false, ["Nov 19", "Now"]]);
  });
});

describe("moneySplit", () => {
  test("cash is capital less the open bets and any unpaid payout; settled is every closed status's total", () => {
    const p = profile({
      bets: [bet({ value: 30_000 }), bet({ value: 6_000 }), bet({ status: "won", closedAt: NOW - 60, value: 1_000, pnl: 500 }), bet({ status: "lost", closedAt: NOW - 90, value: 0, pnl: -50 })],
      betTotals: totals({ open: { n: 2, pnl: 900 }, won: { n: 8, pnl: 34_000 }, lost: { n: 6, pnl: -19_000 }, sold: { n: 2, pnl: -800 } }),
    });
    expect(moneySplit(p)).toEqual({ worth: 123_175, cash: 86_175, inOpen: 36_000, openN: 2, unpaid: 1_000, settled: 14_200, settledN: 16 });
  });

  test("a trimmed profile's split comes from the API's totals, not the few bets it lists", () => {
    const p = profile({
      bets: [bet({ value: 30_000 })],
      betTotals: {
        open: { n: 40, pnl: 900, value: 90_000, listed: 40 },
        won: { n: 8, pnl: 34_000, value: 2_000, listed: 8 },
        lost: { n: 6, pnl: -19_000, value: 0, listed: 6 },
        sold: { n: 2, pnl: -800, value: 0, listed: 2 },
        split: { n: 0, pnl: 0, value: 0, listed: 0 },
      },
    });
    expect(moneySplit(p)).toMatchObject({ inOpen: 90_000, unpaid: 2_000, cash: 31_175, openN: 40 });
  });
});

describe("latestOf", () => {
  test("the API's lines, each with its bet; a line whose bet is not listed is left out", () => {
    const dip = bet({ id: "dip" });
    const p = profile({
      bets: [dip],
      latest: [
        { at: NOW - 60, kind: "buy", bet: "dip", dollars: 175, n: 3 },
        { at: NOW - 90, kind: "sell", bet: "gone", dollars: 4, n: 1 },
      ],
    });
    expect(latestOf(p).map((e) => [e.bet, e.kind, e.at, e.dollars, e.n])).toEqual([[dip, "buy", NOW - 60, 175, 3]]);
  });

  test("without them, worked out from the bets' fills", () => {
    const burst = bet({ id: "dip", fills: [{ at: NOW - 60, side: "BUY", shares: 10, price: 0.5, dollars: 100, tx: null }] });
    expect(latestOf(profile({ bets: [burst] }))).toEqual(activity([burst]));
  });
});

describe("activity", () => {
  test("fills and lost bets, newest first, a payout of nothing left out", () => {
    const lost = bet({ status: "lost", closedAt: NOW - 100, pnl: -400, fills: [{ at: NOW - 900, side: "BUY", shares: 800, price: 0.5, dollars: 400, tx: null }, { at: NOW - 50, side: "REDEEM", shares: 800, price: 0, dollars: 0, tx: null }] });
    const won = bet({ status: "won", closedAt: NOW - 200, outcome: "No", fills: [{ at: NOW - 200, side: "REDEEM", shares: 10, price: 1, dollars: 10, tx: null }] });
    const sold = bet({ status: "sold", closedAt: NOW - 300, fills: [{ at: NOW - 300, side: "SELL", shares: 5, price: 0.6, dollars: 3, tx: null }] });
    expect(activity([lost, won, sold]).map((e) => [e.kind, e.at, e.dollars])).toEqual([
      ["lost", NOW - 100, -400],
      ["paid", NOW - 200, 10],
      ["sell", NOW - 300, 3],
      ["buy", NOW - 900, 400],
    ]);
    expect(activity([lost, won, sold], 2)).toHaveLength(2);
  });

  test("a burst (the same kind on the same bet, each fill within an hour, nothing between) is one event, folded before the limit", () => {
    const buy = (at: number, dollars: number) => ({ at, side: "BUY" as const, shares: 10, price: 0.5, dollars, tx: null });
    const burst = bet({ id: "dip", fills: [buy(NOW - 60, 100), buy(NOW - 120, 50), buy(NOW - 1_000, 25), buy(NOW - 10_000, 5)] });
    const other = bet({ id: "fed", fills: [buy(NOW - 30, 7), buy(NOW - 20_000, 3)] });
    expect(activity([burst, other]).map((e) => [e.bet.id, e.kind, e.at, e.dollars, e.n])).toEqual([
      ["fed", "buy", NOW - 30, 7, 1],
      ["dip", "buy", NOW - 60, 175, 3],
      ["dip", "buy", NOW - 10_000, 5, 1],
      ["fed", "buy", NOW - 20_000, 3, 1],
    ]);
    // The limit counts folded events, so the card reaches back past a burst.
    expect(activity([burst, other], 3).map((e) => e.n)).toEqual([1, 3, 1]);
  });

  test("a run broken by another event, or of another kind, is not folded", () => {
    const fill = (at: number, side: "BUY" | "SELL") => ({ at, side, shares: 10, price: 0.5, dollars: 1, tx: null });
    const a = bet({ id: "a", fills: [fill(NOW - 10, "BUY"), fill(NOW - 30, "BUY"), fill(NOW - 40, "SELL")] });
    const b = bet({ id: "b", fills: [fill(NOW - 20, "BUY")] });
    expect(activity([a, b]).map((e) => [e.bet.id, e.kind, e.n])).toEqual([
      ["a", "buy", 1],
      ["b", "buy", 1],
      ["a", "buy", 1],
      ["a", "sell", 1],
    ]);
  });

  test("ages", () => {
    expect([age(NOW - 30, NOW), age(NOW - 13 * 60, NOW), age(NOW - 5 * 3_600, NOW), age(NOW - 3 * DAY, NOW)]).toEqual(["now", "13m", "5h", "3d"]);
  });
});

describe("glance", () => {
  test("a countdown keeps its larger unit; anything else is left as it is", () => {
    expect(["Closes in 11h 32m", "Starts in 1d 21h", "Closes in 3d", "Closes in 40m", "Closes in 4:05", "Live", "Nov 18", "14:05"].map(glance)).toEqual([
      "Closes in 11h",
      "Starts in 1d",
      "Closes in 3d",
      "Closes in 40m",
      "Closes in 4:05",
      "Live",
      "Nov 18",
      "14:05",
    ]);
  });
});
