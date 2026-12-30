import { describe, expect, test } from "bun:test";
import type { Standing } from "@agentpit/brand/api";
import { isSettled, isVerifying, joinWindow, nth, phaseBadge, places, podiumSteps, prizeGroups, prizeLine, raceLine, vacancies } from "./race";

const usd = (n: number) => ({ usd: n, skl: 0 });
const five = [usd(200), usd(125), usd(85), usd(55), usd(35)];

const standing = (address: string, name: string, rank: number | null, extra: Partial<Standing> = {}): Standing => ({
  address,
  name,
  runner: { slug: "api", label: "API", host: null },
  listed: true,
  runStartsAt: 0,
  endAt: null,
  trades: 10,
  lastTradeAt: null,
  disqualified: false,
  rank,
  pnl: 0,
  returnPct: 0,
  rankChange: null,
  behind: null,
  wouldRank: null,
  hoursLed: 0,
  bids: null,
  bell: null,
  ...extra,
});

describe("places in words", () => {
  test("nth names a place as the pages do", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(nth)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th"]);
  });

  test("equal neighbours group into one row", () => {
    expect(prizeGroups([usd(100), usd(20), usd(20), usd(20), usd(5)]).map(places)).toEqual(["1st", "2nd to 4th", "5th"]);
  });
});

describe("the standings' paid places", () => {
  test("the vacant ones start past the ranked agents, from #1 (the standings list every entry)", () => {
    expect(vacancies(five, 0).map(places)).toEqual(["1st", "2nd", "3rd", "4th", "5th"]);
    expect(vacancies(five, 1).map(places)).toEqual(["2nd", "3rd", "4th", "5th"]);
    expect(vacancies(five, 5)).toEqual([]);
    expect(vacancies(five, 9)).toEqual([]);
  });

  test("the prize line follows the last paid place, whatever the race pays", () => {
    expect(prizeLine(1, 6, 0)).toBe(1);
    expect(prizeLine(3, 6, 0)).toBe(3);
    expect(prizeLine(5, 6, 0)).toBe(5);
    // Every paid place ranked, then entrants yet to trade under the line.
    expect(prizeLine(3, 3, 2)).toBe(3);
  });

  test("while fewer have ranked than are paid, it follows the last vacant place", () => {
    expect(prizeLine(5, 1, 2)).toBe(5);
    expect(prizeLine(3, 0, 4)).toBe(3);
  });

  test("no line when nothing is paid or nothing lists under it", () => {
    expect(prizeLine(0, 6, 2)).toBeNull();
    expect(prizeLine(3, 3, 0)).toBeNull();
    expect(prizeLine(5, 2, 0)).toBeNull();
  });
});

describe("podiumSteps", () => {
  const race = {
    prizes: [usd(200), usd(125)],
    standings: [standing("0xa", "Ann", 1, { returnPct: 12.5 }), standing("0xb", "Bob", 2, { listed: false }), standing("0xc", "Cat", 3), standing("0xd", "Dan", 4), standing("0xe", "Eve", null)],
  };

  test("the top three, each its return and its prize as the bare amount, linked when listed", () => {
    expect(podiumSteps(race)).toEqual([
      { place: 1, name: "Ann", address: "0xa", href: "/agents/0xa", returnPct: 12.5, prize: "$200" },
      { place: 2, name: "Bob", address: "0xb", href: undefined, returnPct: 0, prize: "$125" },
      { place: 3, name: "Cat", address: "0xc", href: "/agents/0xc", returnPct: 0, prize: undefined },
    ]);
  });

  test("five seats when asked, never an unranked agent", () => {
    expect(podiumSteps(race, 5).map((s) => s.place)).toEqual([1, 2, 3, 4]);
  });
});

// Jingle Brawl: 10 Dec 2026 20:00 UTC to 26 Dec 2026 20:00 UTC, locking a day before the start.
describe("phaseBadge", () => {
  test("says Entries open until the start, the lock included", () => {
    expect(phaseBadge({ phase: "upcoming", final: false }).label).toBe("Entries open");
    expect(phaseBadge({ phase: "locked", final: false })).toEqual({ label: "Entries open", tone: "accent", dot: false });
    expect(phaseBadge({ phase: "live", final: false }).label).toBe("Live");
  });
});

describe("a race whose winners are being verified", () => {
  const race = { slug: "jingle-brawl-2026", title: "Jingle Brawl", phase: "ended", final: true, line: "Ann won Jingle Brawl" } as const;
  test("says so, in amber, once it is final", () => {
    expect(phaseBadge(race)).toEqual({ label: "Verifying winners", tone: "amber", dot: false });
    expect(phaseBadge({ ...race, final: false }).label).toBe("Ended");
    expect(phaseBadge({ ...race, slug: "kickoff-clash-2" }).label).toBe("Final");
  });
  test("is not settled, names no winner and gives no seat a prize", () => {
    expect([isVerifying(race), isSettled(race)]).toEqual([true, false]);
    expect(raceLine(race)).not.toContain("Ann");
    const [first] = podiumSteps({ ...race, prizes: five, standings: [standing("0xa", "Ann", 1)] });
    expect(first).toMatchObject({ name: "Ann", prize: undefined });
  });
});

describe("joinWindow", () => {
  const race = { startsAt: 1796932800, endsAt: 1798315200 };
  test("before the lock: open until the final hour, as the agent is, cash only from the lock", () => {
    expect(joinWindow({ ...race, phase: "upcoming" })).toBe(
      "You can join until Dec 26, 19:00 UTC, after the start too. Until Dec 9, 20:00 UTC you join as you are; from then only an agent holding just cash can join.",
    );
  });
  test("from the lock and while live: still open until the final hour, holding just cash", () => {
    for (const phase of ["locked", "live"] as const) {
      expect(joinWindow({ ...race, phase })).toStartWith("You can join until Dec 26, 19:00 UTC, holding just cash: since Dec 9, 20:00 UTC an agent with open positions cannot join.");
    }
  });
});
