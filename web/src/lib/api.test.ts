import { afterAll, expect, mock, spyOn, test } from "bun:test";

// lib/api as the Worker runs it, with the API, the Cache API and the site's address stood in for: which reads may
// become a last good copy is a privacy rule (an agent's and an owner's page must go when the account does).
const API = "https://api.test";
mock.module("../content/site", () => ({ site: { api: API } }));

const kept = new Map<string, Response>();
const puts: string[] = [];
const answers = new Map<string, unknown>();
let down = false;

const global = globalThis as Record<string, unknown>;
const saved = { fetch: global.fetch, caches: global.caches };
global.caches = {
  open: async () => ({
    match: async (url: string) => kept.get(url)?.clone(),
    put: async (url: string, response: Response) => {
      puts.push(url);
      kept.set(url, response);
    },
    delete: async (url: string) => kept.delete(url),
  }),
};
global.fetch = async (url: string) => {
  const body = answers.get(url.slice(API.length));
  if (down || body === undefined) return new Response(null, { status: down ? 502 : 404 });
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
};
const warn = spyOn(console, "warn").mockImplementation(() => {});

afterAll(() => {
  global.fetch = saved.fetch;
  global.caches = saved.caches;
  warn.mockRestore();
});

const { agent, leaderboard, owner } = await import("./api");

const money = { capital: "0", deposited: "0", earned: "0", trend: [] };
const total = { n: 0, pnl: "0" };
answers.set("/agents/0xAbC", { address: "0xAbC", money, bets: [], betTotals: { open: total, won: total, lost: total, sold: total, split: total } });
answers.set("/owners/ada-lovelace", { name: "ada-lovelace", trades: 0, firstTradeAt: 0, lastTradeAt: 0, money: { returnPct: 0, earned: "0" }, agents: [] });
answers.set("/leaderboard", {
  entries: [
    { rank: 1, rankChange: null, name: "ada", address: "0xAbC", runner: "api", earned: "0", returnPct: 0, trades: 3, markets: 3, tradesToday: 0, trend: [], firstTradeAt: 0, lastTradeAt: 0 },
  ],
});

// The writes are not held by a request here (no cloudflare:workers), so they land on their own.
const writes = async (count: number) => {
  for (let i = 0; i < 100 && puts.length < count; i++) await Bun.sleep(5);
};

test("an agent's and an owner's page never become a copy, so an outage cannot bring a deleted one back", async () => {
  expect([await agent("0xAbC"), await owner("ada-lovelace"), await leaderboard()].map((read) => read !== undefined)).toEqual([
    true,
    true,
    true,
  ]);
  await writes(1);
  await Bun.sleep(20);
  expect(puts).toEqual([`${API}/leaderboard`]);
  down = true;
  expect([await agent("0xAbC"), await owner("ada-lovelace")]).toEqual([undefined, undefined]);
  // The board still keeps its copy.
  expect((await leaderboard())?.map((a) => a.name)).toEqual(["ada"]);
});
