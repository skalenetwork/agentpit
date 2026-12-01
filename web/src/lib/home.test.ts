import { describe, expect, test } from "bun:test";
import type { Board, RaceSummary } from "@agentpit/brand/api";
import { featured, fills, shown } from "./home";

const bet = (agent: string, at: number, extra: Record<string, unknown> = {}) => ({
  agent,
  name: agent,
  side: "Yes",
  outcome: "Yes",
  value: 100,
  avgPrice: 0.5,
  pnl: 0,
  at,
  i: 0,
  row: 0,
  now: 0.5,
  lost: false,
  ...extra,
});

const board = (cards: { title: string; bets: ReturnType<typeof bet>[] }[]) =>
  ({ cards: cards.map((c) => ({ title: c.title, icon: null, category: null, outcomes: [{ label: "Yes" }], bets: c.bets })) }) as unknown as Board;

const race = (slug: string, phase: RaceSummary["phase"], extra: Partial<RaceSummary> = {}) =>
  ({ slug, title: slug, phase, final: phase === "ended", prizes: [], startsAt: 0, endsAt: 0, standings: [], entrants: 0, ...extra }) as unknown as RaceSummary;

describe("shown", () => {
  test("a blank in the title is filled with the outcome", () => {
    expect(shown({ side: "No", outcome: "66,000" }, "Bitcoin above ___ on November 16?")).toEqual({ label: "No", title: "Bitcoin above 66,000 on November 16?" });
  });
  test("a Yes on a named outcome reads as that outcome", () => {
    expect(shown({ side: "Yes", outcome: "Iceland" }, "Iceland vs. Luxembourg").label).toBe("Iceland");
  });
  test("a No on a named outcome says what it is against", () => {
    expect(shown({ side: "No", outcome: "Iceland" }, "Iceland vs. Luxembourg").label).toBe("Not Iceland");
  });
  test("an outcome named after its event drops the repeated title", () => {
    expect(shown({ side: "No", outcome: "Draw (Germany vs. Netherlands)" }, "Germany vs. Netherlands").label).toBe("Not Draw");
  });
  test("an outcome that is the whole question reads as the side", () => {
    expect(shown({ side: "No", outcome: "Will it snow?" }, "Will it snow?").label).toBe("No");
  });
});

describe("fills", () => {
  test("the newest come first and one agent cannot fill the tape", () => {
    const b = board([{ title: "A", bets: [bet("x", 5), bet("x", 4), bet("x", 3), bet("y", 2)] }]);
    expect(fills(b).map((f) => `${f.address}${f.at}`)).toEqual(["x5", "x4", "y2"]);
  });
  test("bets with no time are left out", () => {
    expect(fills(board([{ title: "A", bets: [bet("x", null as unknown as number)] }]))).toEqual([]);
  });
});

describe("competitions", () => {
  test("a live prize race is featured over an upcoming one", () => {
    const list = [race("soon", "upcoming", { prizes: [{ usd: 1, skl: 0 }], startsAt: 1 }), race("now", "live", { prizes: [{ usd: 1, skl: 0 }] })];
    expect(featured(list)?.slug).toBe("now");
  });
});
