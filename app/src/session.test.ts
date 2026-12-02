import { describe, expect, test } from "bun:test";
import { ApiError, createSession, type Env, ended, memoryStore, RETRIES, transient } from "./session";

const NOW = 1_800_000_000_000;
const b64 = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, "");
/** A JWT-shaped token: only the claims matter here. */
const jwt = (sub: string, exp: number, tag = "") => `${b64({ alg: "none" })}.${b64({ sub, exp, tag })}.sig`;
const LATER = NOW / 1000 + 300;
const PAST = NOW / 1000 - 10;

type Reply = Response | Error | ((init: RequestInit) => Response | Promise<Response>);
const json = (status: number, body?: unknown, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

/** One fake server and one fake storage shared by any number of "tabs". */
const world = () => {
  const storage = memoryStore();
  const routes = new Map<string, Reply[]>();
  const calls: { path: string; auth: string | null; body: unknown }[] = [];
  let held: Promise<unknown> = Promise.resolve();
  const sleeps: number[] = [];
  const reply = (path: string, ...replies: Reply[]) => routes.set(path, [...(routes.get(path) ?? []), ...replies]);
  const env: Env = {
    base: "",
    storage: () => storage,
    fetch: async (url, init) => {
      const auth = new Headers(init.headers).get("Authorization");
      calls.push({ path: url, auth, body: init.body ? JSON.parse(String(init.body)) : undefined });
      await Promise.resolve();
      const queue = routes.get(url);
      const next = queue && queue.length > 1 ? queue.shift() : queue?.[0];
      if (next === undefined) throw new Error(`no reply for ${url}`);
      if (next instanceof Error) throw next;
      return typeof next === "function" ? next(init) : next.clone();
    },
    lock: (_name, task) => {
      const run = held.then(task, task);
      held = run.catch(() => undefined);
      return run;
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 1,
    now: () => NOW,
    timeout: 50,
  };
  const tab = (overrides: Partial<Env> = {}) => createSession({ ...env, ...overrides });
  const tokens = () => [storage.getItem("agentpit.access_token"), storage.getItem("agentpit.refresh_token")];
  const refreshes = () => calls.filter((call) => call.path === "/auth/refresh");
  return { storage, reply, calls, sleeps, tab, tokens, refreshes, env };
};

const signedInWorld = (access = jwt("u1", LATER, "a1"), refresh = "r1") => {
  const w = world();
  w.tab().start({ access_token: access, refresh_token: refresh });
  return { ...w, access, refresh };
};

const caught = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
};

describe("a call with a live token", () => {
  test("is sent with the token and answered", async () => {
    const w = signedInWorld();
    w.reply("/me", json(200, { user_id: "u1" }));
    expect(await w.tab().request<unknown>("/me")).toEqual({ user_id: "u1" });
    expect(w.calls).toEqual([{ path: "/me", auth: `Bearer ${w.access}`, body: undefined }]);
  });

  test("a 204 answers nothing", async () => {
    const w = signedInWorld();
    w.reply("/me", new Response(null, { status: 204 }));
    expect(await w.tab().request<unknown>("/me", "DELETE")).toBeUndefined();
  });

  test("an error carries status, detail and Retry-After", async () => {
    const w = signedInWorld();
    w.reply("/x", json(429, { detail: "slow down" }, { "Retry-After": "7" }));
    const error = (await caught(w.tab().request<unknown>("/x"))) as ApiError;
    expect([error.status, error.detail, error.kind, error.retryAfter]).toEqual([429, "slow down", "http", 7]);
    expect(transient(error)).toBe(true);
  });

  test("the error envelope's retry_after and code are read from the body, the header only as a fallback", async () => {
    const w = signedInWorld();
    w.reply("/a", json(429, { code: "rate_limited", message: "slow down", detail: "slow down", retry_after: 12 }, { "Retry-After": "3" }));
    w.reply("/b", json(503, { code: "unavailable", message: "try again", retry_after: null }, { "Retry-After": "4" }));
    w.reply("/c", new Response("busy", { status: 502 }));
    const a = (await caught(w.tab().request<unknown>("/a"))) as ApiError;
    const b = (await caught(w.tab().request<unknown>("/b"))) as ApiError;
    const c = (await caught(w.tab().request<unknown>("/c"))) as ApiError;
    expect([a.status, a.code, a.detail, a.retryAfter]).toEqual([429, "rate_limited", "slow down", 12]);
    expect([b.code, b.detail, b.retryAfter]).toEqual(["unavailable", "try again", 4]);
    expect([c.status, c.code, c.detail, c.retryAfter, transient(c)]).toEqual([502, null, null, null, true]);
  });

  test("a body that is not JSON is `invalid`, not a crash", async () => {
    const w = signedInWorld();
    w.reply("/me", new Response("<html>", { status: 200 }));
    expect(((await caught(w.tab().request<unknown>("/me"))) as ApiError).kind).toBe("invalid");
  });

  test("no answer is `network`", async () => {
    const w = signedInWorld();
    w.reply("/me", new TypeError("Failed to fetch"));
    const error = (await caught(w.tab().request<unknown>("/me"))) as ApiError;
    expect([error.status, error.kind, transient(error)]).toEqual([0, "network", true]);
  });

  test("a GET with no answer in time is `timeout`; the caller's own abort stays an abort", async () => {
    const w = signedInWorld();
    const hang = (init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        // Like fetch: an aborted signal rejects at once, or as soon as it aborts.
        if (init.signal?.aborted) reject(init.signal.reason);
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      });
    w.reply("/slow", hang);
    expect(((await caught(w.tab().request<unknown>("/slow"))) as ApiError).kind).toBe("timeout");
    const controller = new AbortController();
    const pending = w.tab().request<unknown>("/slow", "GET", undefined, { signal: controller.signal });
    controller.abort();
    expect(await caught(pending)).not.toBeInstanceOf(ApiError);
  });

  test("a write never times out: it may already have happened", async () => {
    const w = signedInWorld();
    w.reply("/me/agents", async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return json(200, { ok: true });
    });
    expect(await w.tab().request<unknown>("/me/agents", "POST")).toEqual({ ok: true });
  });
});

describe("renewing", () => {
  test("a refused token is renewed once and the call replayed with the new one", async () => {
    const w = signedInWorld();
    const fresh = jwt("u1", LATER, "a2");
    w.reply("/me", json(401), json(200, { user_id: "u1" }));
    w.reply("/auth/refresh", json(200, { access_token: fresh, refresh_token: "r2" }));
    expect(await w.tab().request<unknown>("/me")).toEqual({ user_id: "u1" });
    expect(w.calls.map(({ path, auth }) => [path, auth])).toEqual([
      ["/me", `Bearer ${w.access}`],
      ["/auth/refresh", null],
      ["/me", `Bearer ${fresh}`],
    ]);
    expect(w.refreshes()[0]?.body).toEqual({ refresh_token: "r1" });
    expect(w.tokens()).toEqual([fresh, "r2"]);
  });

  test("a refresh answer without a refresh token keeps the old one", async () => {
    const w = signedInWorld();
    const fresh = jwt("u1", LATER, "a2");
    w.reply("/me", json(401), json(200, {}));
    w.reply("/auth/refresh", json(200, { access_token: fresh, refresh_token: null }));
    await w.tab().request<unknown>("/me");
    expect(w.tokens()).toEqual([fresh, "r1"]);
  });

  test("an expired access token is renewed before the call, saving a refused round trip", async () => {
    const w = signedInWorld(jwt("u1", PAST));
    const fresh = jwt("u1", LATER, "a2");
    w.reply("/me", json(200, {}));
    w.reply("/auth/refresh", json(200, { access_token: fresh, refresh_token: "r1" }));
    await w.tab().request<unknown>("/me");
    expect(w.calls.map(({ path, auth }) => [path, auth])).toEqual([
      ["/auth/refresh", null],
      ["/me", `Bearer ${fresh}`],
    ]);
  });

  test("a clock so far ahead that fresh tokens read as expired falls back to the server's 401 instead of renewing every call", async () => {
    const w = signedInWorld(jwt("u1", PAST));
    w.reply("/auth/refresh", json(200, { access_token: jwt("u1", PAST + 5, "a2"), refresh_token: "r1" }));
    w.reply("/me", json(200, {}));
    const tab = w.tab();
    await tab.request<unknown>("/me");
    await tab.request<unknown>("/me");
    await tab.request<unknown>("/me");
    expect(w.refreshes()).toHaveLength(1);
  });

  test("a refresh token alone (access token lost) is enough to carry on", async () => {
    const w = world();
    w.storage.setItem("agentpit.refresh_token", "r1");
    const tab = w.tab();
    expect(tab.signedIn()).toBe(true);
    w.reply("/auth/refresh", json(200, { access_token: jwt("u1", LATER), refresh_token: "r1" }));
    w.reply("/me", json(200, {}));
    await tab.request<unknown>("/me");
    expect(w.refreshes()).toHaveLength(1);
  });

  test("a refusal from /auth/refresh ends the session and tells listeners", async () => {
    const w = signedInWorld();
    const tab = w.tab();
    let told = 0;
    tab.subscribe(() => told++);
    w.reply("/me", json(401));
    w.reply("/auth/refresh", json(401, { detail: "could not sign you in" }));
    const error = await caught(tab.request<unknown>("/me"));
    expect(ended(error)).toBe(true);
    expect(w.tokens()).toEqual([null, null]);
    expect(tab.signedIn()).toBe(false);
    expect(told).toBe(1);
  });

  test("any other definitive 4xx from /auth/refresh ends it too", async () => {
    const w = signedInWorld();
    w.reply("/me", json(401));
    w.reply("/auth/refresh", json(422));
    expect(ended(await caught(w.tab().request<unknown>("/me")))).toBe(true);
    expect(w.tokens()).toEqual([null, null]);
  });

  test("no answer from /auth/refresh is retried with backoff, then reported as `session` with the session kept", async () => {
    const w = signedInWorld();
    w.reply("/me", json(401));
    w.reply("/auth/refresh", new TypeError("Failed to fetch"));
    const error = (await caught(w.tab().request<unknown>("/me"))) as ApiError;
    expect([error.kind, transient(error), ended(error)]).toEqual(["session", true, false]);
    expect(w.refreshes()).toHaveLength(RETRIES);
    expect(w.sleeps).toEqual([500, 1000, 2000]);
    expect(w.tokens()).toEqual([w.access, "r1"]);
  });

  test("a /auth/refresh that never answers times out and is retried, then reported as `session` with the session kept", async () => {
    const w = signedInWorld();
    w.reply("/me", json(401));
    w.reply(
      "/auth/refresh",
      (init) =>
        new Promise<Response>((_, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        }),
    );
    const error = (await caught(w.tab().request<unknown>("/me"))) as ApiError;
    expect([error.kind, ended(error)]).toEqual(["session", false]);
    expect(w.refreshes()).toHaveLength(RETRIES);
    expect(w.tokens()).toEqual([w.access, "r1"]);
  });

  test("a failure that is not about the network stays what it is", async () => {
    const w = signedInWorld();
    w.reply("/me", new RangeError("bug"));
    expect(await caught(w.tab().request<unknown>("/me"))).toBeInstanceOf(RangeError);
  });

  test("a 5xx from /auth/refresh is retried and a later success carries on", async () => {
    const w = signedInWorld();
    const fresh = jwt("u1", LATER, "a2");
    w.reply("/me", json(401), json(200, { ok: 1 }));
    w.reply("/auth/refresh", json(503), json(502), json(200, { access_token: fresh, refresh_token: "r2" }));
    expect(await w.tab().request<unknown>("/me")).toEqual({ ok: 1 });
    expect(w.refreshes()).toHaveLength(3);
    expect(w.sleeps).toEqual([500, 1000]);
  });

  test("a 429 from /auth/refresh waits at least what the envelope's retry_after says", async () => {
    const w = signedInWorld();
    w.reply("/me", json(401), json(200, {}));
    w.reply("/auth/refresh", json(429, { code: "rate_limited", retry_after: 6 }), json(200, { access_token: jwt("u1", LATER, "a2"), refresh_token: "r1" }));
    await w.tab().request<unknown>("/me");
    expect(w.sleeps).toEqual([6000]);
  });

  test("a 429 from /auth/refresh waits at least what Retry-After says", async () => {
    const w = signedInWorld();
    w.reply("/me", json(401), json(200, {}));
    w.reply("/auth/refresh", json(429, {}, { "Retry-After": "5" }), json(200, { access_token: jwt("u1", LATER, "a2"), refresh_token: "r1" }));
    await w.tab().request<unknown>("/me");
    expect(w.sleeps).toEqual([5000]);
  });

  test("a call still refused with a brand-new token ends the session", async () => {
    const w = signedInWorld();
    w.reply("/me", json(401));
    w.reply("/auth/refresh", json(200, { access_token: jwt("u1", LATER, "a2"), refresh_token: "r2" }));
    expect(ended(await caught(w.tab().request<unknown>("/me")))).toBe(true);
    expect(w.tokens()).toEqual([null, null]);
  });

  test("with no session at all a call fails as ended without asking the server", async () => {
    const w = world();
    expect(ended(await caught(w.tab().request<unknown>("/me")))).toBe(true);
    expect(w.calls).toEqual([]);
  });

  test("calls refused together in one tab share one refresh", async () => {
    const w = signedInWorld();
    const fresh = jwt("u1", LATER, "a2");
    w.reply("/a", json(401), json(200, "a"));
    w.reply("/b", json(401), json(200, "b"));
    w.reply("/c", json(401), json(200, "c"));
    w.reply("/auth/refresh", json(200, { access_token: fresh, refresh_token: "r2" }));
    const tab = w.tab();
    expect(await Promise.all([tab.request<unknown>("/a"), tab.request<unknown>("/b"), tab.request<unknown>("/c")])).toEqual(["a", "b", "c"]);
    expect(w.refreshes()).toHaveLength(1);
  });
});

describe("across tabs", () => {
  test("two tabs refused at once refresh once: the second finds the first one's token under the lock", async () => {
    const w = signedInWorld();
    const fresh = jwt("u1", LATER, "a2");
    w.reply("/a", json(401), json(200, "a"));
    w.reply("/b", json(401), json(200, "b"));
    w.reply("/auth/refresh", json(200, { access_token: fresh, refresh_token: "r2" }));
    const [one, two] = [w.tab(), w.tab()];
    expect(await Promise.all([one.request<unknown>("/a"), two.request<unknown>("/b")])).toEqual(["a", "b"]);
    expect(w.refreshes()).toHaveLength(1);
    expect(w.calls.filter(({ path }) => path === "/b").map(({ auth }) => auth)).toEqual([`Bearer ${w.access}`, `Bearer ${fresh}`]);
  });

  test("without a lock, a refresh refused because another tab already rotated the token adopts that tab's token", async () => {
    const w = signedInWorld();
    const theirs = jwt("u1", LATER, "theirs");
    w.reply("/me", json(401), json(200, "ok"));
    w.reply("/auth/refresh", () => {
      // The other tab won the race: it used r1 and stored the next pair.
      w.storage.setItem("agentpit.access_token", theirs);
      w.storage.setItem("agentpit.refresh_token", "r2");
      return json(401);
    });
    const tab = w.tab({ lock: (_name, task) => task() });
    expect(await tab.request<unknown>("/me")).toBe("ok");
    expect(w.tokens()).toEqual([theirs, "r2"]);
    expect(w.calls.at(-1)?.auth).toBe(`Bearer ${theirs}`);
  });

  test("without a lock, a refresh that succeeds after another tab already rotated keeps that tab's pair", async () => {
    const w = signedInWorld();
    const theirs = jwt("u1", LATER, "theirs");
    w.reply("/me", json(401), json(200, "ok"));
    w.reply("/auth/refresh", () => {
      w.storage.setItem("agentpit.access_token", theirs);
      w.storage.setItem("agentpit.refresh_token", "r2");
      return json(200, { access_token: jwt("u1", LATER, "mine"), refresh_token: "r3" });
    });
    expect(await w.tab({ lock: (_name, task) => task() }).request<unknown>("/me")).toBe("ok");
    expect(w.tokens()).toEqual([theirs, "r2"]);
  });

  test("a sign-out in another tab while refreshing is never undone", async () => {
    const w = signedInWorld();
    w.reply("/me", json(401));
    w.reply("/auth/refresh", () => {
      w.storage.removeItem("agentpit.access_token");
      w.storage.removeItem("agentpit.refresh_token");
      return json(200, { access_token: jwt("u1", LATER, "mine"), refresh_token: "r3" });
    });
    expect(ended(await caught(w.tab().request<unknown>("/me")))).toBe(true);
    expect(w.tokens()).toEqual([null, null]);
  });

  test("a sign-out in another tab while refreshing, then a refusal, stays signed out", async () => {
    const w = signedInWorld();
    w.reply("/me", json(401));
    w.reply("/auth/refresh", () => {
      w.storage.removeItem("agentpit.access_token");
      w.storage.removeItem("agentpit.refresh_token");
      return json(401);
    });
    expect(ended(await caught(w.tab().request<unknown>("/me")))).toBe(true);
    expect(w.tokens()).toEqual([null, null]);
  });

  test("listeners hear sign-in, sign-out and a different person, not a routine rotation", () => {
    const w = world();
    const tab = w.tab();
    let told = 0;
    tab.subscribe(() => told++);
    tab.start({ access_token: jwt("u1", LATER, "a1"), refresh_token: "r1" });
    tab.start({ access_token: jwt("u1", LATER, "a2"), refresh_token: "r2" });
    expect(told).toBe(1);
    w.storage.setItem("agentpit.access_token", jwt("u2", LATER));
    tab.onStorage("agentpit.access_token");
    expect(told).toBe(2);
    tab.onStorage("unrelated.key");
    expect(told).toBe(2);
    w.storage.removeItem("agentpit.access_token");
    w.storage.removeItem("agentpit.refresh_token");
    tab.onStorage(null);
    expect(told).toBe(3);
    expect(tab.signedIn()).toBe(false);
  });
});

test("public calls never carry a token", async () => {
  const w = signedInWorld();
  w.reply("/competitions", json(200, { competitions: [] }));
  await w.tab().open("/competitions");
  expect(w.calls[0]?.auth).toBeNull();
});
