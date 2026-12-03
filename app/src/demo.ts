/**
 * Demo mode: `bun run demo` (vite --mode demo) runs the console with no API
 * server and no WorkOS. When import.meta.env.MODE is "demo", session.ts sends
 * every API call here instead of to fetch(), and main.tsx starts the tab signed
 * in. Other builds fold that check to false, so this file and its fixtures
 * never ship.
 *
 * Most answers come from the golden contract fixtures in
 * packages/contract/fixtures, which tests/test_contract.py checks against the
 * API models. They are moved forward by whole days so they read as current.
 * The fixtures do not cover /me, orders or race entries, so those are built by
 * hand. Changes (a new agent, a rename, a top-up, an entry) stay in memory until
 * the page reloads. Sign out to see /sign-in; any email and any six digits sign
 * back in.
 *
 * ?demo=empty gives an account with no agents, and ?demo=down an API that
 * answers 503 to everything. ?demo=normal goes back. The tab remembers the
 * choice.
 */
import type { BetStatus, Runner, WireBet, WireProfile, WireRaceEntry, WireRaceSummary, WireStanding } from "@agentpit/brand/api";
import { pct } from "@agentpit/brand/format";
import profileFixture from "../../packages/contract/fixtures/agent.normal.json";
import racesFixture from "../../packages/contract/fixtures/competitions.normal.json";
import agentsFixture from "../../packages/contract/fixtures/me-agents.normal.json";
import type { Order, WireAgent } from "./api";
import type { Me } from "./session";

export type Variant = "empty" | "down" | null;

interface Owned extends WireAgent {
  readonly created_at: number;
  readonly trend_start: string | null;
}

interface Reply {
  readonly status: number;
  readonly body?: unknown;
}

const HOUR = 3_600;
const DAY = 86_400;
const RECAP = 7 * DAY;
const GRANT = 100_000_000_000;
const LATENCY = 150;
const KEPT = "agentpit.demo";
const ADDRESS = /0x[0-9a-fA-F]{40}/;
const SLUG = /\/competitions\/([^/]+)$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const API: Runner = { slug: "api", label: "API", host: null };
const SESSION = { access_token: "demo", refresh_token: "demo", token_type: "bearer", user: {} };
const CODES: Readonly<Record<number, string>> = { 404: "not_found", 409: "conflict", 429: "rate_limited", 503: "unavailable" };
const CLOSE: Readonly<Record<number, "won" | "lost" | "sold">> = { 3: "won", 4: "lost", 5: "sold" };
const ORDERS = [
  { side: "BUY", price: "0.42", original_size: "250" },
  { side: "SELL", price: "0.61", original_size: "120" },
] as const;

const ok = (body: unknown, status = 200): Reply => ({ status, body });
const DONE: Reply = { status: 204 };
const fail = (status: number, detail: string): Reply => ({ status, body: { detail, code: CODES[status] ?? `http_${status}`, message: detail, retry_after: null } });
const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("");
const newKey = () => `ap_demo_${hex(16)}`;
const named = (agent: Owned) => agent.handle ?? agent.runner.label;
const total = (bets: readonly WireBet[], status: BetStatus) => {
  const list = bets.filter((bet) => bet.status === status);
  return { n: list.length, pnl: String(list.reduce((sum, bet) => sum + Number(bet.pnl), 0)) };
};

/** Moves every timestamp forward by `by` seconds: unix seconds by range (so 0 and small counts stay), and YYYY-MM-DD days. */
const shift = (value: unknown, by: number): unknown => {
  if (typeof value === "number") return value > 1.7e9 && value < 1.9e9 ? value + by : value;
  if (typeof value === "string") return ISO_DAY.test(value) ? new Date(Date.parse(value) + by * 1000).toISOString().slice(0, 10) : value;
  if (Array.isArray(value)) return value.map((item) => shift(item, by));
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shift(item, by)]));
  return value;
};

/** A fixture's body, moved forward. The API contract tests pin the fixtures to the API, and demo.test.ts pins them to the console's types. */
const load = <T>(fixture: { readonly body: unknown }, by: number) => shift(fixture.body, by) as T;

/** Closes an open fixture bet an hour after its last fill, so the closed tabs and Best and Worst bet have something to show. */
const settle = (bet: WireBet, status: "won" | "lost" | "sold"): WireBet => {
  const closedAt = Math.max(bet.openedAt, ...bet.fills.map((fill) => fill.at)) + HOUR;
  const exit = status === "won" ? 1 : status === "lost" ? 0 : Math.round((bet.entry + 0.08) * 1e6) / 1e6;
  const back = Math.round(bet.shares * exit * 1e6);
  const resolved = status !== "sold";
  const last = status === "won" ? "REDEEM" : status === "sold" ? "SELL" : null;
  return {
    ...bet,
    status,
    closedAt,
    exit,
    endDate: resolved ? closedAt : bet.endDate,
    resolvedAt: resolved ? closedAt : null,
    winner: status === "won" ? bet.outcome : status === "lost" ? (bet.outcome === "No" ? "Yes" : "No") : null,
    sells: status === "sold" ? 1 : 0,
    sold: status === "sold" ? bet.shares : 0,
    held: 0,
    back: String(back),
    value: "0",
    sellsFor: "0",
    pnl: String(back - Number(bet.cost)),
    fills: last ? [{ at: closedAt, side: last, shares: bet.shares, price: exit, dollars: String(back), tx: null }, ...bet.fills] : bet.fills,
  };
};

/** The fixture profile with bets 4 to 6 closed (won, lost, sold) and the totals to match. */
const ledger = (wire: WireProfile): WireProfile => {
  const bets = wire.bets.map((bet, i) => {
    const status = CLOSE[i];
    return status ? settle(bet, status) : bet;
  });
  return { ...wire, bets, betTotals: { open: total(bets, "open"), won: total(bets, "won"), lost: total(bets, "lost"), sold: total(bets, "sold"), split: total(bets, "split") } };
};

/** A daily earned line that climbs to `to` with a wobble. */
const climb = (to: number, days: number) =>
  Array.from({ length: days }, (_, i) => {
    const t = (i + 1) / days;
    return String(Math.round(to * (t ** 1.6 + 0.08 * Math.sin(4 * Math.PI * t))));
  });

/**
 * A fresh in-memory API at `now()`. Fixture times move forward by whole days,
 * rounded down so nothing lands in the future.
 */
export const server = (now: () => number, variant: Variant = null) => {
  const by = Math.floor((now() - racesFixture.body.asOf) / DAY) * DAY;
  const fixed = load<{ readonly competitions: readonly WireRaceSummary[] }>(racesFixture, by).competitions;
  const live = fixed.find((race) => race.phase === "live");
  const upcoming: readonly WireRaceSummary[] = live
    ? [
        {
          ...live,
          slug: "kickoff-clash-3",
          title: "AgentPit Kickoff Clash 3",
          phase: "upcoming",
          startsAt: live.endsAt + DAY,
          endsAt: live.endsAt + DAY + (live.endsAt - live.startsAt),
          final: false,
          entrants: 1,
          ranked: 0,
          standings: [],
          line: "AgentPit Kickoff Clash 3 is open for entries",
        },
      ]
    : [];
  const races = [...upcoming, ...fixed];
  const template = ledger(load<WireProfile>(profileFixture, by));
  const [first] = load<readonly Owned[]>(agentsFixture, by);
  if (!first) throw new Error("demo: me-agents.normal.json lists no agent");
  const orders: readonly Order[] = ORDERS.flatMap((order, i) => {
    const bet = template.bets[i];
    return bet ? [{ id: `demo-${i + 1}`, title: bet.title, outcome: bet.outcome, ...order }] : [];
  });
  const earned = 3_200_000_000;

  let me: Me = { user_id: "demo", email: "demo@agentpit.dev", created_at: first.created_at, show_owner: true, owner_name: "demo_owner" };
  let handles = 150;
  let agents: readonly Owned[] =
    variant === "empty"
      ? []
      : [
          first,
          {
            ...first,
            handle: "nimbus",
            eth_address: "0x0000000000000000000000000000000000000097",
            runner: { slug: "claude-code", label: "Claude Code", host: null },
            equity: String(GRANT + earned),
            earned: String(earned),
            return_pct: 3.2,
            trades: 87,
            markets: 12,
            last_trade_at: first.last_trade_at && first.last_trade_at - 2 * HOUR,
            place: 4,
            place_change: 2,
            trend: climb(earned, first.trend.length),
            competitions: upcoming.map((race) => race.slug),
          },
          {
            ...first,
            handle: "rookie",
            eth_address: "0x0000000000000000000000000000000000000098",
            runner: API,
            created_at: now() - HOUR,
            equity: String(GRANT),
            earned: "0",
            return_pct: 0,
            trades: 0,
            markets: 0,
            last_trade_at: null,
            place: null,
            place_change: null,
            trend: [],
            trend_start: null,
          },
        ];

  const profileOf = (agent: Owned): WireProfile => ({
    ...template,
    name: named(agent),
    address: agent.eth_address,
    runner: agent.runner,
    trades: agent.trades,
    markets: agent.markets,
    lastTradeAt: agent.last_trade_at ?? template.lastTradeAt,
    valuedAt: now(),
    share:
      agent.place === null
        ? `${named(agent)} trades paper money on AgentPit`
        : `${named(agent)} is #${agent.place} of ${template.standing.rankedCount} on AgentPit with a ${pct(agent.return_pct)} return on paper money`,
    standing: { ...template.standing, place: agent.place, placeChange: agent.place_change },
    money: {
      ...template.money,
      returnPct: agent.return_pct,
      capital: agent.equity,
      deposited: String(Number(agent.equity) - Number(agent.earned)),
      earned: agent.earned,
      trend: agent.trend,
      trendStart: agent.trend_start,
    },
  });

  /** The fixture standings leave out the demo agents, so a traded agent takes #2's row and a new one waits to place. */
  const entry = (agent: Owned, { standings, ...race }: WireRaceSummary): WireRaceEntry => {
    const own: WireStanding = {
      address: agent.eth_address,
      name: named(agent),
      runner: agent.runner,
      listed: true,
      runStartsAt: race.startsAt,
      endAt: null,
      trades: 0,
      lastTradeAt: null,
      disqualified: false,
      rank: null,
      earned: "0",
      returnPct: 0,
      rankChange: null,
      behind: null,
      wouldRank: race.phase === "live" ? 7 : null,
      hoursLed: 0,
      bids: null,
      bell: null,
    };
    const [above = null, like, below = null] = standings;
    return like && agent.trades > 0 && (race.phase === "live" || race.phase === "ended")
      ? { race, standing: { ...like, address: own.address, name: own.name, runner: own.runner, rank: 2 }, above, below, line: race.line }
      : { race, standing: own, above: null, below: null, line: race.line };
  };

  const account = (key: string, body: unknown): Reply => {
    switch (key) {
      case "GET /me":
        return ok(me);
      case "PATCH /me/owner": {
        const { name, shown } = body as { readonly name?: string; readonly shown?: boolean };
        if (name?.toLowerCase() === "taken") return fail(409, `Handle '${name}' is already in use`);
        me = { ...me, owner_name: name ?? me.owner_name, show_owner: shown ?? me.show_owner };
        return ok(me);
      }
      case "DELETE /me":
        agents = [];
        return DONE;
      case "GET /me/agents":
        return ok(agents);
      case "POST /me/agents": {
        handles += 1;
        const made = { handle: `agent_${handles}`, eth_address: `0x${hex(20)}`, created_at: now(), runner: API };
        agents = [
          ...agents,
          {
            ...made,
            equity: String(GRANT),
            earned: "0",
            return_pct: 0,
            trades: 0,
            markets: 0,
            last_trade_at: null,
            place: null,
            place_change: null,
            trend: [],
            trend_start: null,
            competitions: [],
            next_top_up_at: 0,
          },
        ];
        return ok({ ...made, api_key: newKey() }, 201);
      }
      case "GET /competitions":
        return ok({ asOf: now(), competitions: races });
      case "POST /auth/code":
        return ok({}, 202);
      case "POST /auth/session":
      case "POST /auth/callback":
      case "POST /auth/refresh":
        return ok(SESSION);
      default:
        return fail(404, "Not Found");
    }
  };

  const owned = (key: string, agent: Owned, slug: string, body: unknown): Reply => {
    const change = (patch: Partial<Owned>) => {
      agents = agents.map((each) => (each === agent ? { ...each, ...patch } : each));
    };
    switch (key) {
      case "PATCH /me/agents/{a}": {
        const { handle } = body as { readonly handle: string };
        const taken = handle.toLowerCase() === "taken" || agents.some((each) => each !== agent && each.handle?.toLowerCase() === handle.toLowerCase());
        if (taken) return fail(409, `Handle '${handle}' is already in use`);
        change({ handle });
        return ok({ handle, eth_address: agent.eth_address, created_at: agent.created_at, runner: agent.runner });
      }
      case "DELETE /me/agents/{a}":
        agents = agents.filter((each) => each !== agent);
        return DONE;
      case "GET /me/agents/{a}/orders":
        return ok(agent.trades > 0 ? orders : []);
      case "POST /me/agents/{a}/api-key":
        return ok({ api_key: newKey() });
      case "POST /me/agents/{a}/top-up": {
        if (agent.next_top_up_at > now()) return fail(429, "The next top-up is 24 hours after the last one");
        const minted = Math.max(0, GRANT - Number(agent.equity));
        if (minted > 0) change({ equity: String(GRANT), next_top_up_at: now() + DAY });
        return ok({ minted: String(minted), balance: String(Math.max(GRANT, Number(agent.equity))), nextAllowedAt: minted > 0 ? now() + DAY : agent.next_top_up_at });
      }
      case "POST /me/agents/{a}/competitions/{slug}":
      case "DELETE /me/agents/{a}/competitions/{slug}": {
        const race = races.find((each) => each.slug === slug);
        if (!race) return fail(404, `There is no competition called ${slug}.`);
        const enter = key.startsWith("POST");
        if (enter && race.phase === "ended") return fail(409, `${race.title} has ended.`);
        // Like the API, entering a race with prizes before the lock moves the owner's entry to this agent.
        const moves = enter && race.prizes.length > 0 && race.phase === "upcoming";
        const without = (each: Owned) => each.competitions.filter((entered) => entered !== slug);
        agents = agents.map((each) => (each === agent ? { ...each, competitions: enter ? [...without(each), slug] : without(each) } : moves ? { ...each, competitions: without(each) } : each));
        return DONE;
      }
      case "GET /agents/{a}":
        return agent.trades > 0 ? ok(profileOf(agent)) : fail(404, "agent not found");
      case "GET /agents/{a}/competitions":
        return ok({ entries: races.filter((race) => agent.competitions.includes(race.slug) && race.endsAt > now() - RECAP).map((race) => entry(agent, race)) });
      default:
        return fail(404, "Not Found");
    }
  };

  return (path: string, method: string, body: unknown): Response => {
    const { pathname } = new URL(path, "http://demo.invalid");
    const address = ADDRESS.exec(pathname)?.[0];
    const agent = address && agents.find((each) => each.eth_address.toLowerCase() === address.toLowerCase());
    const key = `${method} ${pathname.replace(ADDRESS, "{a}").replace(SLUG, "/competitions/{slug}")}`;
    const reply =
      variant === "down"
        ? fail(503, "The demo API is down. Open the console with ?demo=normal to bring it back.")
        : address === undefined
          ? account(key, body)
          : agent
            ? owned(key, agent, SLUG.exec(pathname)?.[1] ?? "", body)
            : fail(404, "agent not found");
    return reply.status === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "Content-Type": "application/json" } });
  };
};

/** ?demo=empty or ?demo=down, remembered for the tab; any other ?demo= value clears it. */
const variant = (): Variant => {
  const asked = new URLSearchParams(location.search).get("demo");
  if (asked !== null) sessionStorage.setItem(KEPT, asked);
  const kept = sessionStorage.getItem(KEPT);
  return kept === "empty" || kept === "down" ? kept : null;
};

let serve: ReturnType<typeof server> | undefined;

/** What session.ts gets instead of fetch() in demo mode, after a short wait so loading states show. */
export const answer = async (path: string, method: string, body: unknown): Promise<Response> => {
  serve ??= server(() => Math.floor(Date.now() / 1000), variant());
  await new Promise((resolve) => setTimeout(resolve, LATENCY));
  return serve(path, method, body);
};
