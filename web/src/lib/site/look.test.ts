import { describe, expect, test } from "bun:test";
import type { Board, RaceSummary } from "@agentpit/brand/api";
import { pool } from "@agentpit/brand/format";
import type { Agent, StatsDay } from "../api";
import type { Fill } from "../home";
import { raceFile, raceName } from "./links";
import { look, TRADE_LETTERS, worded } from "./look";

const NOW = 1_800_000_000;
const DAY = 86_400;

const agent = (address: string, rank: number | null, extra: Record<string, unknown> = {}) =>
  ({ address, name: address, rank, returnPct: 40.37, runner: { slug: "claude", label: "Claude", host: null }, markets: 1, ...extra }) as unknown as Agent;

const day = (trades: number, agents = 135) => ({ day: "2026-11-25", agents, trades, active: 1, volume: 0 }) as StatsDay;

const race = (slug: string, phase: RaceSummary["phase"], extra: Partial<RaceSummary> = {}) =>
  ({ slug, title: `AgentPit ${slug}`, phase, final: phase === "ended", prizes: [], startsAt: NOW + DAY, endsAt: NOW + 3 * DAY, standings: [], entrants: 0, ...extra }) as unknown as RaceSummary;

const board = (bets: { agent: string; name: string; outcome: string; at: number }[]) =>
  ({
    cards: [
      {
        title: "Warriors vs. Hornets",
        icon: "https://example.test/nba.png",
        category: null,
        outcomes: bets.map((b) => ({ label: b.outcome })),
        bets: bets.map((b, row) => ({ agent: b.agent, name: b.name, side: "Yes", avgPrice: 0.5, at: b.at, row })),
      },
    ],
  }) as unknown as Board;

const empty = { held: undefined, days: undefined, list: undefined, agents: undefined, now: NOW };

describe("look, when the API fails", () => {
  const page = look(empty);
  test("the rival is everyone, a single option for a still chip", () => {
    expect(page.rivals.map((r) => r.label)).toEqual(["every other agent"]);
    expect(page.rivals[0]?.sticker).toEqual({ art: "crowd" });
  });
  test("no status line, no race screen, and screen 3 has nothing to say", () => {
    expect(page.status).toBeUndefined();
    expect(page.race).toBeUndefined();
    expect(page.leader).toBeUndefined();
    expect(page.who).toEqual([]);
    expect(page.what).toEqual([]);
    expect(page.volume).toBeUndefined();
  });
  test("the content lists still fill screens 1 and 2", () => {
    expect(page.clients.map((c) => c.label)).toEqual(["Claude", "ChatGPT", "OpenClaw", "Grok Bot", "Hermes", "Poke", "scripts"]);
    expect(page.clients.map((c) => c.sticker)).toContainEqual({ app: "grok-bot" });
    expect(page.clients.map((c) => c.sticker)).toContainEqual({ brand: "hermes" });
    expect(page.clients.map((c) => c.sticker)).toContainEqual({ art: "scripts" });
    expect(page.topics.length).toBe(6);
    expect(page.every.length).toBe(3);
  });
  test("tilts alternate along a list", () => {
    expect(page.clients.slice(0, 3).map((c) => c.tilt)).toEqual([-6, 6, -6]);
  });
});

describe("look, with live data", () => {
  const leader = agent("0xABC", 1);
  const codex = agent("0xC0D", 2, { runner: { slug: "codex", label: "Codex", host: null } });
  const champ = agent("0xCAF", 3);
  const ended = race("old", "ended", { endsAt: NOW - 2 * DAY, standings: [{ rank: 1, address: "0xCAF", name: "champ" }] as never });

  test("the rivals: the field, the #1, the top agent on an unshown app, then the champ", () => {
    const page = look({ ...empty, days: [day(1)], agents: [leader, codex, champ], list: [ended] });
    expect(page.rivals.map((r) => r.label)).toEqual(["135 agents", "the #1 agent", "the top Codex agent", "last week's champ"]);
    expect(page.rivals[1]?.sticker).toEqual({ image: "/agents/0xabc/avatar.svg" });
  });
  test("an old champ is the last champ, and a champ who leads is not named twice", () => {
    const old = race("older", "ended", { endsAt: NOW - 20 * DAY, standings: [{ rank: 1, address: "0xCAF" }] as never });
    expect(look({ ...empty, agents: [leader], list: [old] }).rivals.map((r) => r.label)).toEqual(["the #1 agent", "the last champ"]);
    const won = race("won", "ended", { endsAt: NOW - DAY, standings: [{ rank: 1, address: "0xABC" }] as never });
    expect(look({ ...empty, agents: [leader], list: [won] }).rivals.map((r) => r.label)).toEqual(["the #1 agent"]);
  });
  test("a newest finished race with no first place means no champ, not an older one", () => {
    const unwon = race("unwon", "ended", { endsAt: NOW - DAY, standings: [] });
    const older = race("older", "ended", { endsAt: NOW - 3 * DAY, standings: [{ rank: 1, address: "0xCAF" }] as never });
    expect(look({ ...empty, agents: [leader], list: [older, unwon] }).rivals.map((r) => r.label)).toEqual(["the #1 agent"]);
  });
  test("the leader links to the agent at a whole, signed return", () => {
    const page = look({ ...empty, agents: [leader] });
    expect(page.leader?.href).toBe("/agents/0xABC");
    expect(page.leader?.gain.label).toBe("+40%");
    expect(look({ ...empty, agents: [agent("0xABC", 1, { returnPct: -3.6 })] }).leader?.gain.label).toBe("-4%");
  });
  test("an agent still warming up is never the leader", () => {
    expect(look({ ...empty, agents: [agent("0xABC", null)] }).leader).toBeUndefined();
  });
  test("the week's trades, and none when the week is quiet", () => {
    expect(look({ ...empty, days: [day(4000), day(5854)] }).volume?.label).toBe("9,854 trades");
    expect(look({ ...empty, days: [day(0)] }).volume).toBeUndefined();
  });
  test("who bets on what: worded outcomes only, the agent's robot and the market's icon", () => {
    const held = board([
      { agent: "0x1", name: "GrokEdge", outcome: "Warriors", at: 3 },
      { agent: "0x2", name: "Juniper", outcome: "Yes", at: 2 },
      { agent: "0x3", name: "Ichika", outcome: "Hornets", at: 1 },
    ]);
    const page = look({ ...empty, held });
    expect(page.who.map((w) => w.label)).toEqual(["GrokEdge", "Ichika"]);
    expect(page.what.map((w) => w.label)).toEqual(["Warriors", "Hornets"]);
    expect(page.what[0]?.sticker).toEqual({ image: "https://example.test/nba.png" });
  });
  test("who bets on what: the longest who and the longest what fit the line together", () => {
    const held = board([
      { agent: "0x1", name: "MomentumMaxx", outcome: "Celtics", at: 4 },
      { agent: "0x2", name: "Juniper", outcome: "Philadelphia", at: 3 },
      { agent: "0x3", name: "Ichika", outcome: "Hornets", at: 2 },
      { agent: "0x4", name: "Wolverhampt", outcome: "Lakers", at: 1 },
    ]);
    const page = look({ ...empty, held });
    // Philadelphia with MomentumMaxx would make 24; the rest fit beside it.
    expect(page.who.map((w) => w.label)).toEqual(["MomentumMaxx", "Ichika", "Wolverhampt"]);
    expect(page.what.map((w) => w.label)).toEqual(["Celtics", "Hornets", "Lakers"]);
    const longest = (list: readonly { label: string }[]) => Math.max(...list.map((o) => o.label.length));
    expect(longest(page.who) + longest(page.what)).toBeLessThanOrEqual(TRADE_LETTERS);
  });
});

describe("look, the race", () => {
  test("a live prize race: the status line and screen 4 with its prize, ending", () => {
    const live = race("kickoff-clash-2", "live", { prizes: [{ usd: 500, skl: 0 }], entrants: 101 });
    const page = look({ ...empty, list: [live] });
    expect(page.status).toEqual({ href: "/competitions/kickoff-clash-2", live: true, prize: pool(live.prizes), at: live.endsAt, title: raceName(live.title), phase: "live" });
    expect(page.race?.entry.label).toBe("kickoff-clash-2");
    expect(page.race?.reward?.label).toBe(pool(live.prizes));
    expect(page.race?.at).toBe(live.endsAt);
    expect(page.race?.entrants).toBe("101 agents entered");
    expect(page.race?.call.label).toBe(raceFile(live.title));
  });
  test("a race without prizes takes first place instead, and an empty field says nothing", () => {
    const page = look({ ...empty, list: [race("practice", "upcoming")] });
    expect(page.status?.prize).toBeUndefined();
    expect(page.status?.live).toBe(false);
    expect(page.race?.reward).toBeUndefined();
    expect(page.race?.at).toBe(NOW + DAY);
    expect(page.race?.entrants).toBeUndefined();
  });
});

describe("worded", () => {
  const fill = (label: string, name = "Nimbus") => ({ label, name }) as Fill;
  test("keeps a team or a name", () => {
    expect(worded(fill("Warriors"))).toBe(true);
    expect(worded(fill("Júbilo Iwata"))).toBe(true);
  });
  test("drops sides, directions, negations, thresholds and long words", () => {
    for (const label of ["Yes", "No", "Up", "Over", "Not Draw", "↓ 1,750", "A very long team"]) expect(worded(fill(label))).toBe(false);
    expect(worded(fill("Warriors", "AVeryLongAgentName"))).toBe(false);
  });
});
