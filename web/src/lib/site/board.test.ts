import { describe, expect, test } from "bun:test";
import type { Agent } from "../api";
import { bestDay, CUT, cutRows, dayChange, leadPoints, movers, rowTags, streak, streaks } from "./board";

type Ranked = Agent & { readonly rank: number };

const agent = (rank: number, over: Partial<Omit<Agent, "rank">> = {}): Ranked => ({
  rank,
  rankChange: 0,
  name: `A${rank}`,
  address: `0x${String(rank).padStart(40, "0")}`,
  runner: { slug: "api", label: "API", host: null },
  pnl: 0,
  returnPct: 10 - rank,
  trades: 10,
  markets: 5,
  tradesToday: 0,
  trend: [0, 0],
  firstTradeAt: 0,
  lastTradeAt: 0,
  ...over,
});

describe("dayChange", () => {
  test("earned now minus the last close", () => {
    expect(dayChange({ pnl: 120, trend: [10, 50, 100] })).toBe(70);
    expect(dayChange({ pnl: -5, trend: [20, 0] })).toBe(-25);
  });
  test("nothing before a second close", () => {
    expect(dayChange({ pnl: 120, trend: [120] })).toBeNull();
    expect(dayChange({ pnl: 0, trend: [] })).toBeNull();
  });
});

describe("streak", () => {
  test("counts rising closes back from now", () => {
    expect(streak([5, 1, 2, 3, 4])).toBe(3);
    expect(streak([1, 2, 3, 2])).toBe(0);
    expect(streak([3])).toBe(0);
  });
  test("a day without a valuation (a repeat) and cents of noise end a run", () => {
    expect(streak([1, 2, 2, 3])).toBe(1);
    expect(streak([100, 100.2, 300])).toBe(1);
  });
});

describe("movers", () => {
  test("biggest climbs first, ties by place, then the one biggest fall", () => {
    const board = [agent(1, { rankChange: 2 }), agent(2, { rankChange: 5 }), agent(3, { rankChange: null }), agent(4, { rankChange: 2 }), agent(5, { rankChange: -7 }), agent(6, { rankChange: -1 })];
    const { up, down } = movers(board);
    expect(up.map((a) => a.rank)).toEqual([2, 1, 4]);
    expect(down?.rank).toBe(5);
  });
  test("a quiet day has no movers", () => {
    const { up, down } = movers([agent(1), agent(2)]);
    expect(up).toEqual([]);
    expect(down).toBeUndefined();
  });
});

describe("streaks and the best day", () => {
  const board = [agent(1, { pnl: 4, trend: [1, 2, 3, 4] }), agent(2, { pnl: 9, trend: [0, 5, 9] }), agent(3, { pnl: 1, trend: [3, 1] })];
  test("two or more rising closes, longest first", () => {
    expect(streaks(board).map((s) => [s.agent.rank, s.days])).toEqual([
      [1, 3],
      [2, 2],
    ]);
  });
  test("the most earned since the last close, when anyone earned", () => {
    expect(bestDay(board)?.agent.rank).toBe(2);
    expect(bestDay(board)?.change).toBe(4);
    expect(bestDay([agent(1, { pnl: -3, trend: [0, 1] })])).toBeUndefined();
  });
});

describe("rowTags", () => {
  test("one tag a row: new, then a streak of three, then the most trades today; the bottom gets none (no Dead last)", () => {
    const board = [
      agent(1, { rankChange: null, trend: [1, 2, 3, 4] }),
      agent(2, { trend: [1, 2, 3, 4] }),
      agent(3, { tradesToday: 40 }),
      agent(4, { tradesToday: 2 }),
      agent(5, { returnPct: -3 }),
    ];
    const tags = rowTags(board);
    expect(board.map((a) => tags.get(a)?.label)).toEqual(["New", "Up 3 days", "40 trades today", undefined, undefined]);
    expect(board.map((a) => tags.get(a)?.kind)).toEqual(["new", "streak", "busy", undefined, undefined]);
  });
  test("the busiest tag counts in words: one trade, and thousands with a separator", () => {
    const one = [agent(1), agent(2, { tradesToday: 1 })];
    expect(rowTags(one).get(one[1] as Ranked)?.label).toBe("1 trade today");
    const many = [agent(1), agent(2, { tradesToday: 1_044 })];
    expect(rowTags(many).get(many[1] as Ranked)?.label).toBe("1,044 trades today");
  });
});

describe("headline words", () => {
  test("the lead in points", () => {
    expect(leadPoints([{ returnPct: 40.37 }, { returnPct: 34.1 }])).toBe("6.27");
    expect(leadPoints([{ returnPct: 40.37 }])).toBeUndefined();
  });
});

describe("cutRows", () => {
  const ranks = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  test("ten rows, then the cut: under the five-step podium #6 to #15 show and #16 on hide", () => {
    const { past, after } = cutRows(ranks(6, 93));
    expect(CUT).toBe(10);
    expect(after).toBe(15);
    expect(past.size).toBe(78);
    expect(past.has(15)).toBe(false);
    expect(past.has(16)).toBe(true);
  });
  test("a phone's extra rows (#4 and #5, off its three-step podium) do not count, so the cut follows #15 at every width", () => {
    const { past, after } = cutRows(ranks(4, 93), { counts: (r) => r > 5 });
    expect(after).toBe(15);
    expect(past.has(4) || past.has(5) || past.has(15)).toBe(false);
    expect([...past][0]).toBe(16);
  });
  test("ten rows or fewer: no cut and nothing hidden; eleven: one row past it", () => {
    expect(cutRows(ranks(1, 10))).toEqual({ past: new Set(), after: undefined });
    const eleven = cutRows(ranks(1, 11));
    expect(eleven.after).toBe(10);
    expect([...eleven.past]).toEqual([11]);
  });
});
