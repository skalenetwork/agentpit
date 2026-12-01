import { describe, expect, test } from "bun:test";
import type { Race, Standing, TapeFill } from "@agentpit/brand/api";
import { countedChanges, feed, tradeWords, holders, hourColumns, hoursAtTop, laneTone, leadChanges, longestRun, movers, raceLanes, trades, tradeTotals } from "./story";

const HOUR = 3_600;
const START = 1_794_859_200;

const standing = (address: string, name: string, rank: number | null, extra: Partial<Standing> = {}): Standing => ({
  address,
  name,
  runner: { slug: "api", label: "API", host: null },
  listed: true,
  runStartsAt: START,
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

const fill = (at: number, name: string, kind: TapeFill["kind"]): TapeFill => ({
  at,
  address: `0x${name}`,
  name,
  kind,
  market: "m",
  question: "Will it?",
  outcome: "Yes",
  price: kind === "payout" ? null : 0.5,
  usd: 100,
  fills: 1,
});

// Four hour columns, then the read column (now): A leads, B takes it for two hours, A takes it back now.
const race: Race = {
  slug: "test-race",
  title: "Test race",
  startsAt: START,
  endsAt: START + 10 * 24 * HOUR,
  phase: "live",
  final: false,
  prizes: [{ usd: 200, skl: 0 }],
  entrants: 4,
  ranked: 3,
  line: "",
  builtAt: START + 4 * HOUR + 600,
  leadChanges: 2,
  series: {
    at: [START + HOUR, START + 2 * HOUR, START + 3 * HOUR, START + 4 * HOUR],
    lines: [
      { address: "0xA", ranks: [1, 2, 2, 1, 1] },
      { address: "0xB", ranks: [2, 1, 1, 2, 2] },
      { address: "0xC", ranks: [null, 3, 3, 3, 3] },
    ],
  },
  standings: [
    standing("0xA", "Ann", 1, { hoursLed: 2, rankChange: 1, trades: 30 }),
    standing("0xB", "Bob", 2, { hoursLed: 2, rankChange: -1, trades: 20, behind: 1_234 }),
    standing("0xC", "Cat", 3, { rankChange: 4, trades: 5, runStartsAt: START + 90 * 60 }),
    standing("0xD", "Dan", null, { trades: 0 }),
  ],
  fixtures: [],
  tape: [fill(START + 4 * HOUR + 300, "Ann", "buy"), fill(START + 4 * HOUR + 100, "Bob", "payout")],
};

describe("lead changes", () => {
  test("who held #1 at each column, the read column last", () => {
    expect(holders(race)).toEqual(["0xA", "0xB", "0xB", "0xA", "0xA"]);
  });

  test("every change of #1, with who and when, counts the API's leadChanges", () => {
    const changes = leadChanges(race);
    expect(changes.length).toBe(race.leadChanges);
    expect(changes.map((c) => [c.nth, c.from.name, c.to.name, c.at, c.provisional])).toEqual([
      [1, "Ann", "Bob", START + 2 * HOUR, false],
      [2, "Bob", "Ann", START + 4 * HOUR, false],
    ]);
    expect(countedChanges(race)).toBe(2);
  });

  test("a change seen only in a live race's read column is stamped with the read, provisional and not numbered", () => {
    const now = { ...race, series: { ...race.series, lines: [{ address: "0xA", ranks: [1, 2, 2, 1, 2] }, { address: "0xB", ranks: [2, 1, 1, 2, 1] }] } };
    expect(leadChanges(now).map((c) => [c.nth, c.provisional])).toEqual([
      [1, false],
      [2, false],
      [null, true],
    ]);
    expect(leadChanges(now).at(-1)?.at).toBe(race.builtAt);
    // The API counts 3 now and may say 2 within the hour: the closed count stays 2 either way.
    expect(countedChanges(now)).toBe(2);
  });

  // An ended race: four whole hours, then the end itself (in the series, as the API sends it), then the final read.
  const ended: Race = {
    ...race,
    phase: "ended",
    final: true,
    endsAt: START + 5 * HOUR,
    builtAt: START + 6 * HOUR,
    leadChanges: 2,
    series: {
      at: [START + HOUR, START + 2 * HOUR, START + 3 * HOUR, START + 4 * HOUR, START + 5 * HOUR],
      lines: [
        { address: "0xA", ranks: [1, 1, 1, 1, 2, 1] },
        { address: "0xB", ranks: [2, 2, 2, 2, 1, 2] },
      ],
    },
  };

  test("an ended race counts a change at its end, though the last two columns share the end's time", () => {
    expect(leadChanges(ended).map((c) => [c.nth, c.to.name, c.at, c.provisional])).toEqual([
      [1, "Bob", START + 5 * HOUR, false],
      [2, "Ann", START + 5 * HOUR, false],
    ]);
    expect(countedChanges(ended)).toBe(2);
  });

  test("hour columns leave out an ended race's end column", () => {
    expect(hourColumns(race)).toBe(4);
    expect(hourColumns(ended)).toBe(4);
  });

  test("the longest unbroken run at #1 counts hour columns only", () => {
    expect(longestRun(race)).toEqual({ address: "0xB", name: "Bob", hours: 2 });
    expect(longestRun(ended)).toEqual({ address: "0xA", name: "Ann", hours: 4 });
    expect(longestRun({ ...race, series: { at: [], lines: [] } })).toBeNull();
  });
});

describe("the field", () => {
  test("movers: risers by places gained, then fallers", () => {
    const { risers, fallers } = movers(race);
    expect(risers.map((s) => s.name)).toEqual(["Cat", "Ann"]);
    expect(fallers.map((s) => s.name)).toEqual(["Bob"]);
  });

  test("trades and traders", () => {
    expect(tradeTotals(race)).toEqual({ trades: 55, traders: 3 });
  });

  test("hours at #1, most first", () => {
    expect(hoursAtTop(race).map((a) => [a.name, a.hours])).toEqual([
      ["Ann", 2],
      ["Bob", 2],
    ]);
  });

  test("lanes: #1 accent, the rest of the top five by address; your agent below them ink; everyone else line", () => {
    const field = { standings: ["0x6", "0x2", "0x5", "0x1", "0x4", "0x3", "0xAbC"].map((address, i) => standing(address, address, i + 1)) };
    const tone = laneTone(field, "0xabc");
    expect(["0x6", "0x2", "0x5", "0x1", "0x4", "0x3"].map((address) => tone({ address }))).toEqual(["accent", "pink", "teal", "violet", "orange", "line"]);
    expect(tone({ address: "0xAbC" })).toBe("ink");
    expect(laneTone(field)({ address: "0xAbC" })).toBe("line");
  });
});

describe("the feed", () => {
  test("trades, the latest lead change and the late entries in one row, newest first", () => {
    expect(feed(race).map((e) => e.kind)).toEqual(["trade", "trade", "lead", "joins"]);
    expect(feed({ ...race, tape: [] }).filter((e) => e.kind === "lead").length).toBe(2);
    expect(feed(race, 2).length).toBe(2);
  });

  test("one agent's run of the same kind folds into one row: the dollars summed, the markets counted", () => {
    const tape = [fill(START + 50, "Ann", "payout"), { ...fill(START + 40, "Ann", "payout"), market: "n", outcome: "No" }, fill(START + 30, "Bob", "buy"), fill(START + 20, "Ann", "payout")];
    expect(trades(tape).map((t) => [t.fill.name, t.usd, t.markets, t.outcome, t.at])).toEqual([
      ["Ann", 200, 2, null, START + 50],
      ["Bob", 100, 1, "Yes", START + 30],
      ["Ann", 100, 1, "Yes", START + 20],
    ]);
    expect(trades([fill(START + 2, "Ann", "buy"), fill(START + 1, "Ann", "sell")]).length).toBe(2);
  });

  test("payouts on one market within ten minutes fold across agents: one market settling is one row", () => {
    const tape = [fill(START + 900, "Ann", "payout"), fill(START + 800, "Bob", "buy"), fill(START + 700, "Bob", "payout"), fill(START + 400, "Cat", "payout"), fill(START, "Dan", "payout")];
    expect(trades(tape).map((t) => [t.fill.name, t.usd, t.agents, t.markets, t.at])).toEqual([
      ["Ann", 300, 3, 1, START + 900],
      ["Bob", 100, 1, 1, START + 800],
      ["Dan", 100, 1, 1, START],
    ]);
  });

  test("tape rows in words", () => {
    const [settled, bought] = trades([fill(START + 9, "Ann", "payout"), fill(START + 8, "Bob", "payout"), fill(START + 1, "Cat", "buy")]);
    expect(settled && tradeWords(settled)).toEqual({ title: "2 agents were paid on Yes", sub: "Will it?", label: "Paid" });
    expect(bought && tradeWords(bought)).toEqual({ title: "Cat bought Yes", sub: "Will it?", label: "Bought" });
    const [run] = trades([fill(START + 2, "Ann", "payout"), { ...fill(START + 1, "Ann", "payout"), market: "n", question: "Or this?" }]);
    expect(run && tradeWords(run)).toEqual({ title: "Ann was paid", sub: "2 markets · Will it?", label: "Paid" });
  });

  test("a burst of trades keeps the latest lead change in view, as the last row", () => {
    const burst = { ...race, tape: Array.from({ length: 10 }, (_, i) => fill(race.builtAt - i, `N${i}`, "buy")) };
    const rows = feed(burst, 4);
    expect(rows.map((e) => e.kind)).toEqual(["trade", "trade", "trade", "lead"]);
    expect(rows.at(-1)).toMatchObject({ kind: "lead", change: { nth: 2 } });
    expect(feed(race, 2).map((e) => e.kind)).toEqual(["trade", "lead"]);
  });
});

describe("the race chart's lanes", () => {
  test("a lane's time in the top counts its whole hours there, never the read column", () => {
    // Four hour columns, then the read: Ann and Bob held a place in all four, Cat in three.
    const lanes = raceLanes(race);
    expect(lanes.lanes.map((l) => [l.name, l.hours, l.days])).toEqual(
      expect.arrayContaining([
        ["Ann", 4, 0],
        ["Bob", 4, 0],
        ["Cat", 3, 0],
      ]),
    );
  });

  test("a 7-day race: a lane in the top ten all the way is 7 days there, however few the steps", () => {
    const DAY = 24 * HOUR;
    const endsAt = START + 7 * DAY;
    // Every whole hour of the run, then the end; each line's places at those, then its place now.
    const at = [...Array.from({ length: 7 * 24 }, (_, i) => START + i * HOUR), endsAt];
    const week: Race = {
      ...race,
      phase: "ended",
      final: true,
      endsAt,
      builtAt: endsAt + HOUR,
      series: {
        at,
        lines: [
          { address: "0xA", ranks: [...at.map(() => 1), 1] },
          // Out of the top ten for the first three days, then #2.
          { address: "0xB", ranks: [...at.map((t) => (t < START + 3 * DAY ? 11 : 2)), 2] },
        ],
      },
    };
    const { steps, lanes } = raceLanes(week);
    expect(steps).toBe(7);
    expect(lanes.map((l) => [l.name, l.hours, l.days])).toEqual(
      expect.arrayContaining([
        ["Ann", 168, 7],
        ["Bob", 96, 4],
      ]),
    );
  });
});
