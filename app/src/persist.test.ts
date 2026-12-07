import { describe, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { account, KEYS } from "./api";
import { AGENTS_KEPT, BOOT, createPersistence, KEY, keep, MAX_AGE, restored, trim } from "./persist";
import { memoryStore } from "./session";

const success = (data: unknown, dataUpdatedAt = Date.now()) => ({ status: "success", data, dataUpdatedAt }) as never;
const saved = (queryKey: readonly unknown[], data: unknown = {}) => ({ queryKey, state: success(data) });

const settle = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

describe("what is saved", () => {
  test("the person, a non-empty agent list, competitions, and per-agent profile and entries", () => {
    expect(keep(saved(["me"]))).toBe(true);
    expect(keep(saved(["agents"], [{}]))).toBe(true);
    expect(keep(saved(["competitions"], { competitions: [] }))).toBe(true);
    expect(keep(saved(["profile", "0xabc"]))).toBe(true);
    expect(keep(saved(["profile", "0xabc"], null))).toBe(true);
    expect(keep(saved(["competitions", "0xabc"], []))).toBe(true);
  });

  test("never orders, an empty agent list, or anything that has not succeeded", () => {
    expect(keep(saved(["orders", "0xabc"], []))).toBe(false);
    expect(keep(saved(["agents"], []))).toBe(false);
    expect(keep({ queryKey: ["me"], state: { status: "error", data: undefined, dataUpdatedAt: 0 } as never })).toBe(false);
    expect(keep({ queryKey: ["me"], state: { status: "pending", data: undefined, dataUpdatedAt: 0 } as never })).toBe(false);
  });

  test("per-agent entries are capped at the agents updated most recently", () => {
    const queries = Array.from({ length: AGENTS_KEPT + 3 }, (_, i) => [
      { queryKey: ["profile", `0x${i}`], state: success({}, i) },
      { queryKey: ["competitions", `0x${i}`], state: success([], i) },
    ]).flat();
    const state = trim({ queries: [{ queryKey: ["me"], state: success({}, 0) }, ...queries] as never, mutations: [] });
    const agents = new Set(state.queries.flatMap(({ queryKey }) => (queryKey.length === 2 ? [queryKey[1]] : [])));
    expect(agents.size).toBe(AGENTS_KEPT);
    expect(agents.has("0x0")).toBe(false);
    expect(agents.has(`0x${AGENTS_KEPT + 2}`)).toBe(true);
    expect(state.queries.some(({ queryKey }) => queryKey[0] === "me")).toBe(true);
  });
});

test("data is marked restored until something fetched in this page load replaces it", () => {
  expect(restored(BOOT - 1)).toBe(true);
  expect(restored(BOOT + 1)).toBe(false);
  expect(restored(0)).toBe(false);
});

describe("a saved cache", () => {
  const setup = (who: { current: string | null }, storage = memoryStore(), build = "b1") => ({
    storage,
    persistence: createPersistence({ storage: () => storage, build, identity: () => who.current, delay: 1 }),
  });

  test("comes back for the same person and build, marked for refetch", async () => {
    const who = { current: "user-1" };
    const { storage, persistence } = setup(who);
    const first = new QueryClient();
    await persistence.start(first);
    first.setQueryData(["agents"], [{ name: "a" }]);
    first.setQueryData(["orders", "0xabc"], []);
    await settle();
    expect(storage.getItem(KEY)).toContain('"agents"');
    expect(storage.getItem(KEY)).not.toContain('"orders"');

    // A later page load: everything it holds is now from before BOOT.
    const saved = JSON.parse(storage.getItem(KEY) as string);
    for (const query of saved.clientState.queries) query.state.dataUpdatedAt = BOOT - 1000;
    storage.setItem(KEY, JSON.stringify(saved));
    const second = new QueryClient();
    await setup(who, storage).persistence.start(second);
    expect(second.getQueryData<unknown>(["agents"])).toEqual([{ name: "a" }]);
    expect(second.getQueryState(["agents"])?.isInvalidated).toBe(true);
    expect(restored(second.getQueryState(["agents"])?.dataUpdatedAt ?? 0)).toBe(true);
  });

  test("never holds an API key, though the account reply carries one", async () => {
    const { storage, persistence } = setup({ current: "user-1" });
    const client = new QueryClient();
    await persistence.start(client);
    client.setQueryData(KEYS.me, account({ user_id: "user-1", email: "owner@example.com", created_at: 1, show_owner: false, owner_name: null, api_key: "secret-k" }));
    await settle();
    // The account was saved, so what follows is about what was written, not about nothing being written.
    expect(storage.getItem(KEY)).toContain("owner@example.com");
    expect(storage.getItem(KEY)).not.toContain("api_key");
    expect(storage.getItem(KEY)).not.toContain("secret-k");
  });

  test("is dropped for another person, another build, or when too old", async () => {
    for (const [who, build, age] of [
      ["user-2", "b1", 0],
      ["user-1", "b2", 0],
      ["user-1", "b1", MAX_AGE + 1],
    ] as const) {
      const storage = memoryStore();
      storage.setItem(
        KEY,
        JSON.stringify({ buster: "b1:user-1", timestamp: Date.now() - age, clientState: { mutations: [], queries: [{ queryKey: ["me"], queryHash: '["me"]', state: success({ email: "x" }) }] } }),
      );
      const client = new QueryClient();
      await setup({ current: who }, storage, build).persistence.start(client);
      expect(client.getQueryData(["me"])).toBeUndefined();
      expect(storage.getItem(KEY)).toBeNull();
    }
  });

  test("is wiped when the person signs out, and nothing is saved while signed out", async () => {
    const who: { current: string | null } = { current: "user-1" };
    const { storage, persistence } = setup(who);
    const client = new QueryClient();
    await persistence.start(client);
    client.setQueryData(["me"], { email: "a@example.com" });
    // Signed out before the write: the pending snapshot belongs to someone no longer here.
    who.current = null;
    persistence.reset(client);
    await settle();
    expect(storage.getItem(KEY)).toBeNull();
    client.setQueryData(["me"], { email: "a@example.com" });
    await settle();
    expect(storage.getItem(KEY)).toBeNull();
  });

  test("a different person signing in saves under their own name only", async () => {
    const who = { current: "user-1" };
    const { storage, persistence } = setup(who);
    const client = new QueryClient();
    await persistence.start(client);
    client.setQueryData(["me"], { email: "one@example.com" });
    persistence.flush();
    who.current = "user-2";
    persistence.reset(client);
    expect(client.getQueryData(["me"])).toBeUndefined();
    client.setQueryData(["me"], { email: "two@example.com" });
    await settle();
    const saved = JSON.parse(storage.getItem(KEY) as string);
    expect(saved.buster).toBe("b1:user-2");
    expect(JSON.stringify(saved)).not.toContain("one@example.com");
  });

  test("blocked storage never breaks the console", async () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    const persistence = createPersistence({ storage: () => broken, build: "b1", identity: () => "user-1", delay: 1 });
    const client = new QueryClient();
    await persistence.start(client);
    client.setQueryData(["me"], {});
    await settle();
    persistence.reset(client);
  });
});
