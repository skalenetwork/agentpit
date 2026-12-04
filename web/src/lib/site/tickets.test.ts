import { describe, expect, test } from "bun:test";
import { type Bet, board, type WireCard } from "@agentpit/brand/api";
import { marketName, positions, shortTitle, tickets, ticketOf, ticketOfBet } from "./tickets";

const NOW = Date.UTC(2026, 10, 25) / 1000;

// The board as the API sends it (dollars in millionths), read through the brand's own board(), so every card's bets
// are what the pages get: one per agent, outcome row and side, the biggest first.
const wire = (agent: string, side: string, value: number, pnl: number, avgPrice: number, at: number | null = NOW) => ({
  agent,
  name: agent,
  side,
  value: String(Math.round(value * 1e6)),
  avgPrice,
  pnl: String(Math.round(pnl * 1e6)),
  at,
});
const outcome = (label: string, bets: ReturnType<typeof wire>[]) => ({ label, question: label, slug: label, url: null, market: 1, price: 0.5, ask: null, change24h: null, team: null, bets });
const card = (slug: string, category: string | null, outcomes: ReturnType<typeof outcome>[]): WireCard => ({
  slug,
  title: slug,
  icon: null,
  category,
  url: null,
  volume: null,
  kind: "multi",
  state: "live",
  startTime: null,
  trading: true,
  endDate: null,
  resolvedAt: null,
  outcomeCount: outcomes.length,
  lead: 0,
  outcomes,
});
const boardOf = (cards: WireCard[]) => board({ asOf: NOW, liveMarkets: cards.length, tab: "agents", tabs: [], q: null, page: 1, pages: 1, total: cards.length, cards, sports: null });

// Hatcher holds two outcomes of each crypto event: ETH's ↓ 1,000 is its big one; on BTC, ↓ 50,000 loses $438 and
// ↑ 100,000 makes $1,117, so the two summed would read "+$679" under the first one's name.
const live = boardOf([
  card("eth", "Crypto", [outcome("↓ 1,000", [wire("Hatcher", "No", 15_344, 291, 0.94)]), outcome("↑ 5,000", [wire("Hatcher", "No", 2_900, 56, 0.9), wire("bo", "Yes", 9_000, -400, 0.2)])]),
  card("btc", "Crypto", [outcome("↓ 50,000", [wire("Hatcher", "No", 7_900, -438, 0.82)]), outcome("↑ 100,000", [wire("Hatcher", "No", 4_700, 1_117, 0.7), wire("zed", "Yes", 3_000, 20, 0.1)])]),
  card("iran", "World", [outcome("November 30", [wire("hannn", "Yes", 19_477, 2_389, 0.87)])]),
  card("fed", "Crypto", [outcome("25 bps", [wire("bo", "Yes", 500, 5, 0.9)])]),
]);
const [eth, btc] = live.cards;

describe("ticketOf", () => {
  test("one agent's position on one outcome: it states that outcome and sums only its bets", () => {
    const t = ticketOf(btc!, btc!.bets.filter((b) => b.agent === "Hatcher"));
    expect(t).toMatchObject({ head: "↓ 50,000", side: "No", value: 7_900, pnl: -438, stake: 8_338, avg: "82¢" });
  });

  test("bets on the same outcome and side fold into one, at the shares' average price", () => {
    const bets = eth!.bets.filter((b) => b.agent === "Hatcher" && b.row === 0);
    const twice = [bets[0]!, { ...bets[0]!, value: 2_000, pnl: 0, avgPrice: 0.5 }];
    // $15,053 bought at 94¢ and $2,000 at 50¢: $17,053 over 16,014 + 4,000 shares.
    expect(ticketOf(eth!, twice)).toMatchObject({ head: "↓ 1,000", value: 17_344, pnl: 291, stake: 17_053, avg: "85¢" });
  });
});

describe("positions", () => {
  test("one per agent, outcome and side, the biggest first", () => {
    expect(positions(eth!).map((t) => [t.name, t.head, t.value])).toEqual([
      ["Hatcher", "↓ 1,000", 15_344],
      ["bo", "↑ 5,000", 9_000],
      ["Hatcher", "↑ 5,000", 2_900],
    ]);
  });
});

describe("tickets", () => {
  const read = (set: readonly { slug: string; name: string; value: number }[]) => set.map((t) => `${t.slug} ${t.name} ${t.value}`);

  test("each market's biggest single position, most at stake first, never one agent's outcomes summed", () => {
    const set = tickets(live, { max: 5, perAgent: 5, perCategory: 5 });
    expect(read(set)).toEqual(["iran hannn 19477", "eth Hatcher 15344", "btc Hatcher 7900", "fed bo 500"]);
    expect(set.find((t) => t.slug === "btc")).toMatchObject({ head: "↓ 50,000", pnl: -438 });
  });

  test("an agent past its cap gives way to the market's next biggest position", () => {
    expect(read(tickets(live, { perAgent: 1, perCategory: 5 }))).toEqual(["iran hannn 19477", "eth Hatcher 15344", "btc zed 3000", "fed bo 500"]);
  });

  test("a category past its cap is skipped, and max takes the markets in the board's order", () => {
    expect(read(tickets(live, { perCategory: 1 }))).toEqual(["iran hannn 19477", "eth Hatcher 15344"]);
    expect(read(tickets(live, { max: 2 }))).toEqual(["eth Hatcher 15344", "btc Hatcher 7900"]);
  });
});

const bet = (over: Partial<Bet>): Bet => ({
  eventTitle: null,
  endDate: null,
  resolvedAt: null,
  winner: null,
  kickoff: null,
  trading: null,
  id: "bet-1",
  title: "Will it happen?",
  icon: null,
  url: null,
  category: null,
  outcome: "Yes",
  status: "won",
  openedAt: NOW - 3_600,
  closedAt: NOW,
  buys: 1,
  sells: 0,
  entry: 0.5,
  exit: null,
  shares: 100,
  sold: 0,
  held: 100,
  cost: 50,
  back: 100,
  value: 0,
  sellsFor: 0,
  pnl: 50,
  fills: [],
  prices: [],
  ...over,
});

describe("marketName", () => {
  test("the event's title when it is whole, the market's when there is none", () => {
    expect(marketName({ eventTitle: "Chelsea vs. Arsenal", title: "Will Chelsea win?" })).toBe("Chelsea vs. Arsenal");
    expect(marketName({ eventTitle: null, title: "Will Chelsea win?" })).toBe("Will Chelsea win?");
  });

  test("a blank that stands for one price is filled from the market's title", () => {
    expect(marketName({ eventTitle: "Bitcoin above ___ on November 25?", title: "Will the price of Bitcoin be above $60,000 on November 25?" })).toBe(
      "Bitcoin above $60,000 on November 25?",
    );
    expect(marketName({ eventTitle: "Will NVIDIA (NVDA) finish week of November 2 above___?", title: "Will NVIDIA (NVDA) finish week of November 2 above $210?" })).toBe(
      "Will NVIDIA (NVDA) finish week of November 2 above $210?",
    );
  });

  test("any other blank gives way to the market's title", () => {
    // A date, a number that is not a price, a range of prices, a price the event already names.
    expect(marketName({ eventTitle: "Government shutdown by...?", title: "Government shutdown by December 31?" })).toBe("Government shutdown by December 31?");
    expect(marketName({ eventTitle: "Will Predict.fun launch a token by ___?", title: "Will Predict.fun launch a token by November 30, 2026?" })).toBe(
      "Will Predict.fun launch a token by November 30, 2026?",
    );
    expect(marketName({ eventTitle: "Trump approval rating at least ___ on November 27?", title: "Will Trump's approval rating be at least 41.0 on November 27, 2026?" })).toBe(
      "Will Trump's approval rating be at least 41.0 on November 27, 2026?",
    );
    expect(
      marketName({ eventTitle: "Netflix (NFLX) closes week of Nov 16 at ___?", title: "Will Netflix (NFLX) close at $60-$70 on the final day of trading of the week of Nov 16 – Nov 20?" }),
    ).toBe("Will Netflix (NFLX) close at $60-$70 on the final day of trading of the week of Nov 16 – Nov 20?");
    expect(marketName({ eventTitle: "Anthropic closes below IPO price ($83) by ___?", title: "Will Anthropic close below its IPO price ($83) by November 23?" })).toBe(
      "Will Anthropic close below its IPO price ($83) by November 23?",
    );
  });
});

describe("shortTitle", () => {
  test("drops the trailing question mark and parenthetical, keeps one inside", () => {
    expect(shortTitle("Bitcoin price on November 27?")).toBe("Bitcoin price on November 27");
    expect(shortTitle("US x Iran Effective Ceasefire begins by December 31? (2 week pause)")).toBe("US x Iran Effective Ceasefire begins by December 31");
    expect(shortTitle("Will NVIDIA (NVDA) finish week of November 2 above $210?")).toBe("Will NVIDIA (NVDA) finish week of November 2 above $210");
  });
});

describe("ticketOfBet", () => {
  test("a templated event keeps its strike on the ticket", () => {
    const t = ticketOfBet(
      bet({ eventTitle: "Bitcoin above ___ on November 25?", title: "Will the price of Bitcoin be above $60,000 on November 25?", outcome: "No" }),
      { address: "0x508Dc1908de7452DdAc855D2bbc18722b331e92A", name: "gondalL" },
    );
    expect(t.market).toBe("Bitcoin above $60,000 on November 25");
    expect(t.head).toBe("No");
    expect(t.value).toBe(100);
  });
});
