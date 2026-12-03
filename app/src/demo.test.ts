import { expect, test } from "bun:test";
import { profile, type RaceHead, raceEntries, type WireProfile, type WireRaceEntry } from "@agentpit/brand/api";
import { betTabs, highlights } from "@agentpit/brand/bets";
import { agent, type NewAgent, type WireAgent } from "./api";
import { server } from "./demo";

// 03:00 UTC, earlier in the day than the fixtures' 14:58: rounding the shift to the nearest day would put their times in the future.
const NOW = Date.UTC(2026, 11, 2, 3) / 1000;
const DAY = 86_400;

const demo = (variant: "empty" | "down" | null = null) => {
  const serve = server(() => NOW, variant);
  const read = async <T>(path: string, method = "GET", body?: unknown) => {
    const response = serve(path, method, body);
    expect(response.ok).toBe(true);
    return (await response.json()) as T;
  };
  return { serve, read, agents: async () => (await read<readonly WireAgent[]>("/me/agents")).map(agent) };
};

test("every demo answer still reads as the console's types, with every state to show", async () => {
  const { read, agents } = demo();
  const list = await agents();
  expect(list.map((each) => [each.name, each.trades > 0, each.equity < 100_000])).toEqual([
    ["agent_150", true, true],
    ["nimbus", true, false],
    ["rookie", false, false],
  ]);
  const { competitions } = await read<{ readonly competitions: readonly RaceHead[] }>("/competitions");
  expect(competitions.map((race) => race.phase)).toEqual(["upcoming", "live", "ended", "ended"]);
  for (const each of list) {
    const entries = raceEntries(await read<{ readonly entries: readonly WireRaceEntry[] }>(`/agents/${each.eth_address}/competitions`));
    expect(entries.length).toBe(1);
    if (each.trades === 0) continue;
    const shown = profile(await read<WireProfile>(`/agents/${each.eth_address}`));
    expect([shown.name, shown.money.returnPct]).toEqual([each.name, each.return_pct]);
    expect(highlights(shown.bets)).not.toBeNull();
    expect(betTabs(shown)?.tabs.map((tab) => tab.status)).toEqual(["open", "won", "lost", "sold"]);
  }
});

test("fixture times move to the past of now, never past it", async () => {
  const { read } = demo();
  const [first] = await read<readonly WireAgent[]>("/me/agents");
  const shown = await read<WireProfile>(`/agents/${first?.eth_address}`);
  const times = [first?.last_trade_at ?? 0, shown.firstTradeAt, shown.lastTradeAt, ...shown.bets.flatMap((bet) => [bet.openedAt, ...bet.fills.map((fill) => fill.at)])];
  expect(Math.max(...times)).toBeLessThanOrEqual(NOW);
  expect(Math.max(...times)).toBeGreaterThan(NOW - DAY);
  const { competitions } = await read<{ readonly competitions: readonly RaceHead[] }>("/competitions");
  expect(competitions.find((race) => race.phase === "live")?.endsAt).toBeGreaterThan(NOW);
});

test("a new agent is listed at once, so the key sheet can close", async () => {
  const { serve, read, agents } = demo();
  const response = serve("/me/agents", "POST", undefined);
  expect(response.status).toBe(201);
  const made = (await response.json()) as NewAgent;
  expect(made.api_key).toStartWith("ap_demo_");
  expect((await agents()).find((each) => each.eth_address === made.eth_address)?.trades).toBe(0);
  await read(`/me/agents/${made.eth_address}`, "PATCH", { handle: "fresh" });
  expect((await agents()).at(-1)?.name).toBe("fresh");
});

test("a top-up refills equity, then waits a day", async () => {
  const { serve, read, agents } = demo();
  const [first] = await agents();
  const path = `/me/agents/${first?.eth_address}/top-up`;
  expect(Number((await read<{ readonly minted: string }>(path, "POST")).minted)).toBeGreaterThan(0);
  expect((await agents())[0]?.equity).toBe(100_000);
  expect(serve(path, "POST", undefined).status).toBe(429);
});

test("entering an upcoming race with prizes moves the owner's entry, and leaving answers 204 with no body", async () => {
  const { serve, agents } = demo();
  const [, nimbus, rookie] = await agents();
  const [race] = nimbus?.competitions ?? [];
  expect(serve(`/me/agents/${rookie?.eth_address}/competitions/${race}`, "POST", undefined).status).toBe(204);
  expect((await agents()).map((each) => each.competitions.includes(race ?? ""))).toEqual([false, false, true]);
  const left = serve(`/me/agents/${rookie?.eth_address}/competitions/${race}`, "DELETE", undefined);
  expect([left.status, left.body]).toEqual([204, null]);
  expect((await agents()).some((each) => each.competitions.includes(race ?? ""))).toBe(false);
});

test("taken names, unknown routes and the other states answer like the API", async () => {
  const { serve, agents } = demo();
  const [first] = await agents();
  expect(serve(`/me/agents/${first?.eth_address}`, "PATCH", { handle: "nimbus" }).status).toBe(409);
  expect(serve("/me/owner", "PATCH", { name: "taken" }).status).toBe(409);
  const missing = serve("/nowhere", "GET", undefined);
  expect([missing.status, await missing.json()]).toEqual([404, { detail: "Not Found", code: "not_found", message: "Not Found", retry_after: null }]);
  expect(serve(`/agents/0x${"0".repeat(40)}`, "GET", undefined).status).toBe(404);
  expect(await demo("empty").read<readonly WireAgent[]>("/me/agents")).toEqual([]);
  expect(demo("down").serve("/me/agents", "GET", undefined).status).toBe(503);
});
