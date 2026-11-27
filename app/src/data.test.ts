import { expect, test } from "bun:test";
import { stale, describe as trouble } from "./errors";
import { freshness, interval, POLL, RECOVER, retry, STALE } from "./freshness";
import * as schemas from "./schemas";
import { ApiError } from "./session";

const query = (status: "success" | "error" | "pending", error: unknown = null) => ({ state: { status, error } }) as Parameters<ReturnType<typeof interval>>[0];

test("no cadence polls every 3 s except the one a person is watching", () => {
  expect(POLL).toEqual({ live: 15_000, slow: 60_000, account: false, watch: 3_000 });
  expect(STALE.account).toBeGreaterThanOrEqual(60_000);
  expect(freshness("live").staleTime).toBe(STALE.live);
});

test("a query that failed for a passing reason is tried again on a beat, even one that never polls", () => {
  expect(interval("account")(query("success"))).toBe(false);
  expect(interval("account")(query("error", new ApiError(0, null, "network")))).toBe(RECOVER);
  expect(interval("live")(query("error", new ApiError(503)))).toBe(RECOVER);
  expect(interval("live")(query("error", new ApiError(404)))).toBe(POLL.live);
  expect(interval("account")(query("error", new ApiError(0, null, "invalid")))).toBe(false);
});

test("only failures that can pass are retried, and only a few times", () => {
  const network = new ApiError(0, null, "network");
  expect([retry(0, network), retry(2, network), retry(3, network)]).toEqual([true, true, false]);
  expect([retry(0, new ApiError(500)), retry(0, new ApiError(429)), retry(0, new ApiError(0, null, "session")), retry(0, new ApiError(0, null, "timeout"))]).toEqual([true, true, true, true]);
  expect([retry(0, new ApiError(401)), retry(0, new ApiError(404)), retry(0, new ApiError(409)), retry(0, new ApiError(0, null, "invalid")), retry(0, new Error("bug"))]).toEqual([
    false,
    false,
    false,
    false,
    false,
  ]);
});

test("every failure reads as what is happening and what to do", () => {
  expect(trouble(new ApiError(0, null, "network"))).toMatchObject({ action: "retry", recovering: true });
  expect(trouble(new ApiError(502)).text).toContain("trouble");
  expect(trouble(new ApiError(0, "x", "invalid"))).toMatchObject({ action: "reload", recovering: false });
  expect(trouble(new TypeError("Failed to fetch dynamically imported module: /assets/agent-1.js"))).toMatchObject({ action: "reload" });
  expect(trouble(new Error("render bug"))).toMatchObject({ action: "reload" });
  expect(trouble(new ApiError(400, "Bad name")).text).toBe("Bad name");
  expect(stale(new Error("Importing a module script failed."))).toBe(true);
});

const agent = {
  handle: null,
  eth_address: "0xabc",
  runner: { slug: "api", label: "API", host: null },
  equity: "100000000000",
  earned: "0",
  return_pct: 0,
  trades: 0,
  markets: 0,
  last_trade_at: null,
  place: null,
  place_change: null,
  trend: [],
  competitions: [],
  next_top_up_at: 0,
};

test("a response of the expected shape is passed on whole, extra fields included", () => {
  const data = [{ ...agent, brand_new_field: 1 }];
  expect(schemas.check<unknown>(schemas.agents, "agents", data)).toBe(data);
});

test("a response of another shape fails loudly, by name, and is not retried", () => {
  const original = console.error;
  console.error = () => undefined;
  try {
    const { equity: _, ...broken } = agent;
    let error: unknown;
    try {
      schemas.check(schemas.agents, "agents", [broken]);
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).kind).toBe("invalid");
    expect((error as ApiError).message).toContain("0.equity");
    expect(retry(0, error)).toBe(false);
    expect(() => schemas.check(schemas.agents, "agents", { detail: "oops" })).toThrow(ApiError);
    expect(() => schemas.check(schemas.agents, "agents", [{ ...agent, equity: "1.5" }])).toThrow(ApiError);
  } finally {
    console.error = original;
  }
});

test("the account and other key shapes are checked", () => {
  expect(() => schemas.check(schemas.me, "account", { user_id: "u", email: null, created_at: 1, show_owner: false, owner_name: null })).not.toThrow();
  expect(() => schemas.check(schemas.me, "account", { user_id: "u" })).toThrow(ApiError);
  expect(() => schemas.check(schemas.orders, "orders", [{ id: "1", title: "t", side: "HOLD", outcome: "Yes", price: "0.5", original_size: "1" }])).toThrow(ApiError);
  expect(() => schemas.check(schemas.competitions, "competitions", { competitions: [] })).not.toThrow();
});
