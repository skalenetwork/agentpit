import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { account } from "./api";
import { stale, describe as trouble } from "./errors";
import { freshness, interval, POLL, RECOVER, retry, STALE } from "./freshness";
import { reloadOnce, shouldReload, WINDOW } from "./reload";
import * as schemas from "./schemas";
import { ApiError, failure } from "./session";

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

const quiet = <T>(run: (reported: string[][]) => T) => {
  const reported: string[][] = [];
  const error = console.error;
  console.error = () => undefined;
  schemas.onMismatch((_what, fields) => reported.push([...fields]));
  try {
    return run(reported);
  } finally {
    console.error = error;
    schemas.onMismatch((what, fields) => console.warn(`Unexpected fields in the ${what} response; showing defaults for them:`, fields));
  }
};

test("a response of the expected shape passes, extra fields included, and nothing is reported", () =>
  quiet((reported) => {
    const data = [{ ...agent, brand_new_field: 1 }];
    expect(schemas.check<unknown>(schemas.agents, "agents", data)).toEqual(data);
    expect(reported).toEqual([]);
  }));

test("an odd display field degrades to a neutral value, is reported, and the rest renders", () =>
  quiet((reported) => {
    const { equity: _, ...missing } = agent;
    const [first, second] = schemas.check<{ equity: string; return_pct: number; trend: string[]; place: number | null; eth_address: string }[]>(schemas.agents, "agents", [
      { ...missing, return_pct: null, trend: "nope", place: "4" },
      { ...agent, eth_address: "0xdef" },
    ]);
    expect([first?.equity, first?.return_pct, first?.trend, first?.place]).toEqual(["0", 0, [], null]);
    expect(second?.eth_address).toBe("0xdef");
    expect(reported).toHaveLength(1);
    expect(reported[0]?.map((line) => line.split(":")[0])).toEqual(["agent.equity", "agent.return_pct", "agent.place", "agent.trend"]);
  }));

test("a missing core field fails the screen loudly, by name, and is not retried", () =>
  quiet(() => {
    const { eth_address: _, ...anonymous } = agent;
    let error: unknown;
    try {
      schemas.check(schemas.agents, "agents", [anonymous]);
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).kind).toBe("invalid");
    expect((error as ApiError).message).toContain("0.eth_address");
    expect(retry(0, error)).toBe(false);
    expect(() => schemas.check(schemas.agents, "agents", { detail: "oops" })).toThrow(ApiError);
    expect(() => schemas.check(schemas.me, "account", { email: "a@b.c" })).toThrow(ApiError);
    expect(() => schemas.check(schemas.competitions, "competitions", { competitions: [{ title: "no slug" }] })).toThrow(ApiError);
  }));

test("the account, orders and competitions degrade the same way", () =>
  quiet((reported) => {
    expect(schemas.check<unknown>(schemas.me, "account", { user_id: "u" })).toEqual({ user_id: "u", email: null, created_at: 0, show_owner: false, owner_name: null });
    expect(schemas.check<unknown>(schemas.orders, "orders", [{ id: "1", side: 0 }])).toEqual([{ id: "1", title: "", side: "", outcome: "", price: "", original_size: "" }]);
    expect(schemas.check(schemas.competitions, "competitions", { competitions: [{ slug: "s", phase: 3 }] })).toMatchObject({ competitions: [{ slug: "s", phase: "ended", prizes: [] }] });
    expect(reported).toHaveLength(3);
  }));

// The one object that is not loose: it is saved in the browser, so an API key in the reply must stop here.
test("the account keeps only its own fields, never an API key the server sends", () =>
  quiet((reported) => {
    const fields = { user_id: "u", email: "a@example.com", created_at: 1, show_owner: true, owner_name: "owner" };
    const kept = account({ ...fields, api_key: "secret-k", eth_address: "0x1", has_password: false, brand_new_field: 1 });
    expect(kept).toEqual(fields);
    expect(Object.keys(kept).sort()).toEqual(Object.keys(fields).sort());
    expect("api_key" in kept).toBe(false);
    expect(JSON.stringify(kept)).not.toContain("secret-k");
    expect(reported).toEqual([]);
    expect(() => account({ api_key: "secret-k" })).toThrow(ApiError);
  }));

/*
 * The API's golden responses, published by the contract work in
 * packages/contract/fixtures. Skipped while that folder is not in this
 * checkout (it lands with the contract branch).
 */
const FIXTURES = join(import.meta.dir, "../../packages/contract/fixtures");
const fixtures = existsSync(FIXTURES) ? readdirSync(FIXTURES) : [];
const SCHEMAS: Record<string, readonly [schemas: Parameters<typeof schemas.check>[0], what: string]> = {
  "me-agents": [schemas.agents, "agents"],
  competitions: [schemas.competitions, "competitions"],
  agent: [schemas.profile, "agent profile"],
};

describe.skipIf(fixtures.length === 0)("the contract's fixtures", () => {
  const cases = fixtures.flatMap((file) => {
    const match = /^([a-z-]+)\.(normal|empty|stale|error)\.json$/.exec(file);
    const schema = match?.[1] ? SCHEMAS[match[1]] : undefined;
    return match && schema ? [{ file, state: match[2], schema }] : [];
  });

  test("cover every endpoint the console checks", () => {
    expect(new Set(cases.map(({ file }) => file.split(".")[0]))).toEqual(new Set(Object.keys(SCHEMAS)));
  });

  for (const { file, state, schema } of cases)
    test(`${file} ${state === "error" ? "reads as a typed error" : "passes with nothing degraded"}`, async () => {
      const { status, body, headers } = JSON.parse(readFileSync(join(FIXTURES, file), "utf8")) as { status: number; body: unknown; headers: Record<string, string> };
      if (state === "error") {
        const error = await failure(new Response(JSON.stringify(body), { status, headers }));
        expect(error.status).toBe(status);
        expect(error.code).toEqual(expect.any(String));
        expect(error.detail).toEqual(expect.any(String));
        return;
      }
      quiet((reported) => {
        const [shape, what] = schema;
        expect(() => schemas.check(shape, what, body)).not.toThrow();
        expect(reported).toEqual([]);
      });
    });
});

test("a chunk from before a deploy reloads the page once, then leaves the choice to the person", () => {
  const store = new Map<string, string>();
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) };
  let reloads = 0;
  const reload = () => reloads++;
  // A fresh tab reloads; a module-level flag then answers "already reloading" until the page is gone.
  expect(reloadOnce(storage, 1_000_000, reload)).toBe(true);
  expect(reloads).toBe(1);
  expect(reloadOnce(storage, 1_000_001, reload)).toBe(true);
  expect(reloads).toBe(1);
});

test("the reload guard refuses a second reload within its window and allows one after it", () => {
  const store = new Map<string, string>([["agentpit.reloaded_at", "1000000"]]);
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) };
  expect(shouldReload(storage, 1_000_000 + WINDOW - 1)).toBe(false);
  expect(shouldReload(storage, 1_000_000 + WINDOW + 1)).toBe(true);
  expect(shouldReload(undefined, 0)).toBe(false);
});
