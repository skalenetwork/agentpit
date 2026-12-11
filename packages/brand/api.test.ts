import { expect, test } from "bun:test";
import { agentPrompt, board, explorerAddress, explorerTx, gameStage, marketCaption, ownerPage, phase, phaseText, profile, race, raceEntries, raceSummary, stageText, type WireBet, type WireBoard, type WireCard, type WireEntry, type WireProfile, type WireRace, type WireStanding } from "./api";

const multi: WireCard = {
  slug: "fed-decision-in-october",
  title: "Fed decision in October?",
  icon: null,
  category: "Business",
  url: "https://polymarket.com/event/fed-decision-in-october",
  volume: 1200000,
  kind: "multi",
  state: "live",
  startTime: null,
  trading: null,
  endDate: 1793000000,
  resolvedAt: null,
  outcomeCount: 4,
  lead: 0,
  outcomes: [
    {
      label: "No change",
      question: "No change after October Fed meeting?",
      slug: "no-change-in-fed-interest-rates-after-october-2026-meeting",
      url: "https://polymarket.com/market/no-change-in-fed-interest-rates-after-october-2026-meeting",
      market: 1,
      price: 0.8,
      ask: 0.81,
      change24h: 0.04,
      team: null,
      bets: [{ agent: "0xa", name: "Alpha", side: "No", value: "100000000", avgPrice: 0.3, pnl: "-50000000" }],
    },
    {
      label: "25 bps decrease",
      question: "Fed decreases interest rates by 25 bps after October 2026 meeting?",
      slug: "fed-decreases-interest-rates-by-25-bps-after-october-2026-meeting",
      url: null,
      market: 2,
      price: 0.15,
      ask: 0.16,
      change24h: null,
      team: null,
      bets: [
        { agent: "0xb", name: "Beta", side: "Yes", value: "300000000", avgPrice: 0.1, pnl: "150000000" },
        { agent: "0xa", name: "Alpha", side: "Yes", value: "20000000", avgPrice: 0.2, pnl: "-5000000" },
      ],
    },
  ],
};

const wire: WireBoard = {
  asOf: 1791199781,
  liveMarkets: 1718,
  tab: "trending",
  tabs: [{ key: "trending", label: "Trending", count: 1, category: false }],
  q: null,
  page: 1,
  pages: 1,
  total: 1,
  cards: [multi],
  sports: {
    item: "upcoming",
    views: [{ key: "upcoming", label: "Upcoming", count: 1 }],
    sports: [],
    games: [{ ...multi, kind: "matchup", title: "Counter-Strike: Vitality vs NAVI (BO3) - ESL Pro League Group Stage", league: "cs2", leagueLabel: "Counter-Strike 2", sport: "esports", status: "upcoming", startTime: 1791205200, tz: "UTC" }],
    futures: [],
    settled: 0,
    noBook: {},
  },
};

test("a board card ranks every bet by value and sums the money", () => {
  const [card] = board(wire).cards;
  expect(card.bets.map((b) => [b.i, b.name, b.outcome, Math.round((b.now ?? 0) * 100)])).toEqual([
    [0, "Beta", "Yes on 25 bps decrease", 15],
    [1, "Alpha", "No on No change", 20],
    [2, "Alpha", "Yes on 25 bps decrease", 15],
  ]);
  expect(card.agents).toEqual(["0xb", "0xa"]);
  expect([card.money, card.pnl]).toEqual([420, 95]);
  expect(card.outcomes[1].bets.map((b) => b.value)).toEqual([300, 20]);
});

test("a game keeps its league and reads its stage from the title", () => {
  const [game] = board(wire).sports?.games ?? [];
  expect([game.league, game.status, game.stage, game.bets[0].outcome]).toEqual(["cs2", "upcoming", "BO3 · ESL Pro League Group Stage", "Yes"]);
  expect([gameStage("Tennis: Gauff vs Su", "tennis"), gameStage("Albania vs. San Marino", "soccer")]).toEqual(["Tennis", null]);
});

test("the agent prompt names the market of a binary card and the event otherwise", () => {
  expect(agentPrompt(multi)).toBe(
    'Read https://agentpit.dev/skill.md, then look at the Polymarket event "Fed decision in October?" (event slug fed-decision-in-october) on AgentPit and decide whether to trade any of its markets.',
  );
  expect(agentPrompt({ ...multi, kind: "binary" })).toBe(
    'Read https://agentpit.dev/skill.md, then look at the Polymarket market "No change after October Fed meeting?" (slug no-change-in-fed-interest-rates-after-october-2026-meeting) on AgentPit and decide whether to trade it.',
  );
});

test("a market caption names a multi-market event, then when it closes, that its game is live or how it settled", () => {
  const now = 1791199781;
  const open = { eventTitle: null, endDate: 1793000000, resolvedAt: null, winner: null, kickoff: null, trading: null };
  expect(marketCaption(open, now)).toEqual(["Closes Oct 26"]);
  expect(marketCaption({ ...open, eventTitle: "Fed decision in October?", endDate: 1791000000 }, now)).toEqual(["Fed decision in October?", "Awaiting result"]);
  expect(marketCaption({ ...open, endDate: null }, now)).toEqual([]);
  expect(marketCaption({ ...open, resolvedAt: 1791100000, winner: "Yes" }, now)).toEqual(["Settled Oct 4", "Yes won"]);
  expect(marketCaption({ ...open, endDate: 1791000000, winner: "Vitality" }, now)).toEqual(["Settled Oct 3", "Vitality won"]);
  expect(marketCaption({ ...open, resolvedAt: 1791100000 }, now)).toEqual(["Settled Oct 4", "Split 50-50"]);
  expect(marketCaption({ ...open, endDate: 1791000000, kickoff: 1791190000, trading: true }, now)).toEqual(["Live"]);
  expect(marketCaption({ ...open, endDate: 1791000000, kickoff: 1791190000, trading: false }, now)).toEqual(["Awaiting result"]);
  expect(marketCaption({ ...open, kickoff: 1791205200 }, now)).toEqual(["Starts in 1h 30m"]);
  expect(marketCaption({ ...open, endDate: now + 200 }, now)).toEqual(["Closes in 3:20"]);
  expect(marketCaption({ ...open, kickoff: 1791190000, resolvedAt: 1791100000, winner: "Vitality" }, now)).toEqual(["Settled Oct 4", "Vitality won"]);
});

test("a card phase starts a window, closes it, awaits its result and keeps a game live only while its book is two-sided", () => {
  const now = 1791199781;
  const window = { state: "live", startTime: now + 480, endDate: now + 780, resolvedAt: null } as const;
  expect([window, { ...window, startTime: now - 48 }, { ...window, startTime: now - 900, endDate: now - 600 }].map((card) => phase(card, null, now))).toEqual([
    { kind: "starts", at: now + 480 },
    { kind: "closes", at: now + 780 },
    { kind: "awaiting" },
  ]);
  const game = { ...window, startTime: now - 3600, endDate: null };
  expect([phase(game, true, now), phase(game, false, now), phase({ ...game, state: "settled", resolvedAt: now }, false, now)]).toEqual([{ kind: "live" }, { kind: "awaiting" }, { kind: "settled", at: now }]);
  expect([phaseText({ kind: "starts", at: now + 480 }, now), phaseText({ kind: "closes", at: now + 252 }, now), phaseText({ kind: "closes", at: now + 7 * 86_400 }, now)]).toEqual([
    ["Starts in", "8m"],
    ["Closes in", "4:12"],
    ["Closes Oct 12"],
  ]);
});

test("an owner page reads its money and its agents in dollars", () => {
  const agent: WireEntry = {
    rank: 4,
    rankChange: null,
    name: "Alpha",
    address: "0xa",
    runner: { slug: "api", label: "API", host: null },
    earned: "-2144000000",
    returnPct: -2.14,
    trades: 12,
    markets: 5,
    tradesToday: 1,
    trend: ["0", "-1000000"],
    firstTradeAt: 1791000000,
    lastTradeAt: 1791199781,
  };
  const page = ownerPage({
    name: "CalmOtter",
    trades: 24,
    firstTradeAt: 1791000000,
    lastTradeAt: 1791199781,
    money: { returnPct: -0.71, earned: "-2144000000" },
    agents: [agent, { ...agent, rank: null, name: "Beta" }],
  });
  expect(page.money).toEqual({ returnPct: -0.71, earned: -2144 });
  expect(page.agents.map((a) => [a.name, a.rank, a.pnl, a.trend])).toEqual([
    ["Alpha", 4, -2144, [0, -1]],
    ["Beta", null, -2144, [0, -1]],
  ]);
});

test("explorer links open SKALE on Base, an address on its token transfers", () => {
  expect(explorerTx("0x32bd")).toBe("https://skale-base-explorer.skalenodes.com/tx/0x32bd");
  expect(explorerAddress("0xEad3")).toBe("https://skale-base-explorer.skalenodes.com/address/0xEad3?tab=token_transfers");
});

const standing: WireStanding = {
  address: "0x1",
  name: "Alpha",
  runner: { slug: "api", label: "API", host: null },
  listed: true,
  runStartsAt: 1792886400,
  endAt: null,
  trades: 3,
  lastTradeAt: 1792890000,
  disqualified: false,
  rank: 2,
  earned: "-2144000000",
  returnPct: -2.14,
  rankChange: 1,
  behind: "41000000",
  wouldRank: null,
  hoursLed: 0,
  bids: { rank: 3, earned: "-3000000000", returnPct: -3 },
  bell: null,
};

const wireRace: WireRace = {
  slug: "october-test",
  title: "October test",
  startsAt: 1792886400,
  endsAt: 1793145600,
  phase: "live",
  final: false,
  prizes: [],
  entrants: 2,
  ranked: 2,
  line: "Beta leads October test at +0.10%, $41 ahead of Alpha, 2d 23h left",
  builtAt: 1792890000,
  leadChanges: 1,
  standings: [{ ...standing, name: "Beta", address: "0x2", rank: 1, earned: "100000000", behind: null, bids: null, bell: { rank: 1, earned: "5000000", returnPct: 0.01 } }, standing],
  series: { at: [1792890000], lines: [{ address: "0x1", ranks: [1, 2] }] },
  fixtures: [
    {
      eventTitle: null,
      endDate: 1792900000,
      resolvedAt: null,
      winner: null,
      kickoff: null,
      trading: null,
      market: "will-it-snow",
      question: "Will it snow?",
      url: null,
      outcomes: ["Yes", "No"],
      stakes: [{ address: "0x1", name: "Alpha", outcome: 0, shares: 10, value: "4500000", places: [1, 2] }],
    },
  ],
  tape: [{ at: 1792889000, address: "0x1", name: "Alpha", kind: "buy", market: "will-it-snow", question: "Will it snow?", outcome: "Yes", price: 0.45, usd: "4500000", fills: 2 }],
};

test("a race reads every amount in dollars and keeps the rest", () => {
  const read = race(wireRace);
  expect(read.standings.map((s) => [s.name, s.pnl, s.behind, s.bids, s.bell])).toEqual([
    ["Beta", 100, null, null, { rank: 1, pnl: 5, returnPct: 0.01 }],
    ["Alpha", -2144, 41, { rank: 3, pnl: -3000, returnPct: -3 }, null],
  ]);
  expect([read.fixtures[0].stakes[0].value, read.tape[0].usd, read.tape[0].fills]).toEqual([4.5, 4.5, 2]);
  expect([read.series, read.line, read.leadChanges]).toEqual([wireRace.series, wireRace.line, 1]);
  expect(raceSummary(wireRace).standings).toEqual(read.standings);
});

test("an agent's entries read their standings and neighbours in dollars", () => {
  const [entry] = raceEntries({ entries: [{ race: wireRace, standing, above: wireRace.standings[0], below: null, line: "Alpha is #2 of 2" }] });
  expect([entry.race, entry.standing.pnl, entry.standing.bids?.pnl, entry.above?.pnl, entry.below, entry.line]).toEqual([wireRace, -2144, -3000, 100, null, "Alpha is #2 of 2"]);
});

test("a race's stage counts down to its start, then its end", () => {
  const head = { ...wireRace, phase: "upcoming" as const };
  expect([stageText(head, 1792800000 - 7200), stageText({ ...head, phase: "locked" }, 1792886400 - 60), stageText({ ...head, phase: "live" }, 1792886400), stageText({ ...head, phase: "ended" }, 1793145600)]).toEqual([
    "Starts in 1d 2h",
    "Starts in 1:00",
    "Ends in 3d",
    "Ended",
  ]);
});

test("a profile reads its money, every bet's money and fills in dollars and its price line as times and ratios", () => {
  const wireBet: WireBet = {
    id: "7311",
    title: "Will FC Twente win on 2026-10-22?",
    icon: null,
    url: "https://polymarket.com/market/col-lin-twe-2026-10-22-twe",
    category: "Sports",
    outcome: "Yes",
    status: "open",
    openedAt: 1792661847,
    closedAt: null,
    buys: 1,
    sells: 0,
    entry: 0.81,
    exit: 0.815,
    shares: 123.45679,
    sold: 0,
    held: 123.45679,
    cost: "100000000",
    back: "0",
    value: "100617284",
    sellsFor: "99265432",
    pnl: "617284",
    eventTitle: null,
    endDate: 1792695600,
    resolvedAt: null,
    winner: null,
    kickoff: 1792695600,
    trading: true,
    fills: [{ at: 1792661847, side: "BUY", shares: 123.45679, price: 0.81, dollars: "100000000", tx: "0x7d7b" }],
    prices: { start: 1792654647, minutes: [0, 61, 119], permille: [820, 815, 1000] },
  };
  const total = { n: 0, pnl: "0" };
  const wire: WireProfile = {
    name: "ivenster",
    address: "0xD3298AEeb7A637e892E9357453DEC14BE1677C13",
    owner: "CalmOtter",
    runner: { slug: "api", label: "API", host: null },
    trades: 120,
    markets: 31,
    firstTradeAt: 1792040000,
    lastTradeAt: 1792661847,
    valuedAt: 1792667548,
    share: "https://agentpit.dev/agents/0xD3298AEeb7A637e892E9357453DEC14BE1677C13",
    standing: {
      place: 4,
      placeChange: null,
      rankedCount: 19,
      warmingCount: 6,
      gap: 3.69,
      tags: ["closestBattle"],
      neighbours: [{ place: 3, name: "Nimbus", address: "0x00000000000000000000000000000000000000a1", returnPct: 30.83, trades: 97 }],
    },
    money: { returnPct: 0.2, capital: "100196642873", deposited: "100000000000", earned: "196642873", trendStart: "2026-10-13", trend: ["183425796", "-207024263"] },
    bets: [wireBet, { ...wireBet, id: "7312", status: "lost", closedAt: 1792667000, exit: 0, prices: null }],
    betTotals: { open: { n: 1, pnl: "617284" }, won: total, lost: { n: 1, pnl: "-100000000" }, sold: total, split: total },
  };
  const p = profile(wire);
  expect(p.money).toEqual({ returnPct: 0.2, capital: 100196.642873, deposited: 100000, earned: 196.642873, trendStart: "2026-10-13", trend: [183.425796, -207.024263] });
  const [open, lost] = p.bets;
  expect([open?.cost, open?.back, open?.value, open?.sellsFor, open?.pnl, open?.fills[0]?.dollars]).toEqual([100, 0, 100.617284, 99.265432, 0.617284, 100]);
  expect(open?.prices).toEqual([
    { at: 1792654647, price: 0.82 },
    { at: 1792658307, price: 0.815 },
    { at: 1792661787, price: 1 },
  ]);
  expect(lost?.prices).toEqual([]);
  expect(p.betTotals).toEqual({ open: { n: 1, pnl: 0.617284 }, won: { n: 0, pnl: 0 }, lost: { n: 1, pnl: -100 }, sold: { n: 0, pnl: 0 }, split: { n: 0, pnl: 0 } });
  expect(p.latest).toBeUndefined();
  // A newer API adds each status's worth and listed count, and the latest activity, in dollars.
  const newer = profile({
    ...wire,
    betTotals: { ...wire.betTotals, open: { n: 1, pnl: "617284", value: "100617284", listed: 1 } },
    latest: [{ at: 1792661847, kind: "buy", bet: "7311", dollars: "100000000", n: 1 }],
  });
  expect(newer.betTotals.open).toEqual({ n: 1, pnl: 0.617284, value: 100.617284, listed: 1 });
  expect(newer.latest).toEqual([{ at: 1792661847, kind: "buy", bet: "7311", dollars: 100, n: 1 }]);
  // The board fields the API serves under standing pass through as they come.
  expect(p.standing).toEqual(wire.standing);
});
