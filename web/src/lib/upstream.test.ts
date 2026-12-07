import { afterAll, afterEach, expect, spyOn, test } from "bun:test";
import { BREAK_MS, BUDGET_MS, createLoader, type Deps, KEEP_S, PROBE_MS, type Store, TRY_MS, WRITE_EVERY_MS } from "./upstream";

// The loader with every part stood in for: a scripted API, a Map for the Cache API, a clock that moves only when the
// script or a wait says so, and the writes collected so a test can wait for them.
const BASE = "https://api.test";
const START = 1_700_000_000_000;

type Step = { readonly answer: Response | Promise<Response>; readonly takes?: number } | { readonly throws: unknown; readonly takes?: number };

const respond = (body: unknown, code = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: code, headers: { "content-type": "application/json", ...headers } });
const json = (body: unknown, code = 200, headers: Record<string, string> = {}): Step => ({ answer: respond(body, code, headers) });
const status = (code: number, headers: Record<string, string> = {}): Step => ({ answer: new Response(null, { status: code, headers }) });
const timeout = (name = "TimeoutError"): Step => ({ throws: new DOMException("The operation timed out.", name), takes: TRY_MS });

/** A mapper that, like brand/api's, throws on a body not in the shape it takes. */
const n = (wire: { readonly n: number }): number => {
  if (typeof wire.n !== "number") throw new TypeError("not the shape the mapper takes");
  return wire.n;
};

const world = (overrides: Partial<Deps> = {}) => {
  let clock = START;
  const script: Step[] = [];
  const asked: string[] = [];
  const timeouts: number[] = [];
  const slept: number[] = [];
  const deferred: Promise<unknown>[] = [];
  const kept = new Map<string, Response>();
  const puts: string[] = [];
  const store: Store = {
    match: async (url) => kept.get(url)?.clone(),
    put: async (url, response) => {
      puts.push(url);
      kept.set(url, response);
    },
  };
  const deps: Deps = {
    fetch: async (url) => {
      asked.push(url);
      const step = script.shift();
      if (step === undefined) throw new Error(`nothing scripted for ${url}`);
      clock += step.takes ?? 10;
      if ("throws" in step) throw step.throws;
      return step.answer;
    },
    store: async () => store,
    defer: (work) => {
      deferred.push(work);
    },
    sleep: async (ms) => {
      slept.push(ms);
      clock += ms;
    },
    random: () => 0.5,
    now: () => clock,
    timeout: (ms) => {
      timeouts.push(ms);
      return new AbortController().signal;
    },
    ...overrides,
  };
  return {
    load: createLoader(BASE, deps),
    script: (...steps: Step[]) => {
      script.push(...steps);
    },
    /** A copy kept by an earlier read, `age` seconds ago. */
    seed: (key: string, body: unknown, age = 120) => {
      kept.set(BASE + key, respond(body, 200, { "x-stored-at": String(Math.floor(clock / 1000) - age) }));
    },
    tick: (ms: number) => {
      clock += ms;
    },
    now: () => clock,
    settle: () => Promise.all(deferred),
    kept,
    puts,
    asked,
    timeouts,
    slept,
  };
};

const warned: string[] = [];
const warn = spyOn(console, "warn").mockImplementation((message?: unknown) => {
  warned.push(String(message));
});

afterEach(() => {
  warned.length = 0;
});

afterAll(() => {
  warn.mockRestore();
});

test("an answer comes back mapped, and its copy is kept with our own headers only", async () => {
  const w = world();
  w.script(json({ n: 7 }, 200, { etag: 'W/"abc"', "cache-control": "public, no-cache", "x-as-of": "1699999990", "set-cookie": "a=b" }));
  expect(await w.load("/stats", n)).toBe(7);
  await w.settle();
  const copy = w.kept.get(`${BASE}/stats`);
  const header = (name: string) => copy?.headers.get(name) ?? null;
  expect([w.asked, w.puts]).toEqual([[`${BASE}/stats`], [`${BASE}/stats`]]);
  expect(["content-type", "cache-control", "x-as-of", "x-stored-at", "etag", "set-cookie"].map(header)).toEqual([
    "application/json",
    `public, max-age=${KEEP_S}`,
    "1699999990",
    String(Math.floor(w.now() / 1000)),
    null,
    null,
  ]);
  expect(await copy?.json()).toEqual({ n: 7 });
});

test("a 404 is null at once: one read, no copy written, and none served", async () => {
  const w = world();
  w.seed("/agents/0xabc", { n: 1 });
  w.script(status(404));
  expect(await w.load("/agents/0xabc", n)).toBeNull();
  await w.settle();
  expect([w.asked.length, w.puts, w.slept, warned]).toEqual([1, [], [], []]);
});

test("a 5xx is asked once more after a short wait, with a whole try's time", async () => {
  const w = world();
  w.script(status(503), json({ n: 3 }));
  expect(await w.load("/stats", n)).toBe(3);
  // The wait is 50 to 250 ms; random() is 0.5 here.
  expect([w.asked.length, w.slept, w.timeouts]).toEqual([2, [150], [TRY_MS, TRY_MS]]);
});

test("a dropped connection and a body that is not JSON are each asked once more", async () => {
  const dropped = world();
  dropped.script({ throws: new TypeError("fetch failed") }, json({ n: 4 }));
  expect(await dropped.load("/stats", n)).toBe(4);
  const garbled = world();
  garbled.script({ answer: new Response("<html>Bad gateway</html>") }, json({ n: 5 }));
  expect(await garbled.load("/stats", n)).toBe(5);
  expect([dropped.asked.length, garbled.asked.length]).toEqual([2, 2]);
});

test("a timeout is not asked again: the copy answers at once", async () => {
  for (const name of ["TimeoutError", "AbortError"]) {
    const w = world();
    w.seed("/stats", { n: 9 });
    w.script(timeout(name));
    expect(await w.load("/stats", n)).toBe(9);
    expect([w.asked.length, w.slept]).toEqual([1, []]);
  }
  expect(warned).toHaveLength(2);
});

test("a second try is made only when the budget still holds one, and gets what is left of it", async () => {
  // A 503 after 4.5 s leaves 1.35 s once the wait is taken: too little.
  const late = world();
  late.script({ ...status(503), takes: 4500 });
  expect(await late.load("/stats", n)).toBeUndefined();
  // A 503 after 4 s leaves 1.85 s: enough, and the second try times out with it.
  const close = world();
  close.script({ ...status(503), takes: 4000 }, json({ n: 2 }));
  expect(await close.load("/stats", n)).toBe(2);
  expect([late.asked.length, close.timeouts]).toEqual([1, [TRY_MS, BUDGET_MS - 4000 - 150]]);
});

test("a Retry-After is waited out when it fits the budget, and skips the second try when it does not", async () => {
  const short = world();
  short.script(status(503, { "retry-after": "1" }), json({ n: 1 }));
  expect(await short.load("/stats", n)).toBe(1);
  const long = world();
  long.script(status(503, { "retry-after": "10" }));
  expect(await long.load("/stats", n)).toBeUndefined();
  expect([short.slept, long.asked.length, long.slept]).toEqual([[1000], 1, []]);
});

test("a 429 is not asked again, and the copy answers", async () => {
  const w = world();
  w.seed("/leaderboard", { n: 6 });
  w.script(status(429));
  expect(await w.load("/leaderboard", n)).toBe(6);
  expect([w.asked.length, w.slept]).toEqual([1, []]);
});

test("any other 4xx stays undefined, never asked again and never served from a copy", async () => {
  const w = world();
  w.seed("/stats", { n: 1 });
  w.script(status(400));
  expect(await w.load("/stats", n)).toBeUndefined();
  expect([w.asked.length, warned]).toEqual([1, []]);
});

test("when both tries fail, the last good copy answers and says how old it is; with none kept, undefined", async () => {
  const w = world();
  w.seed("/stats", { n: 8 }, 120);
  w.script(status(502), status(502));
  expect(await w.load("/stats", n)).toBe(8);
  expect(warned).toEqual(["api /stats: last good copy, stored 120s ago"]);
  const bare = world();
  bare.script(status(502), status(502));
  expect(await bare.load("/stats", n)).toBeUndefined();
});

test("a copy the mapper no longer takes is as good as none, while a live body it cannot take still throws", async () => {
  const stale = world();
  stale.seed("/stats", { old: true });
  stale.script(status(503), status(503));
  expect(await stale.load("/stats", n)).toBeUndefined();
  const live = world();
  live.script(json({ old: true }));
  await expect(live.load("/stats", n)).rejects.toThrow("not the shape");
  await live.settle();
  expect(live.puts).toEqual([]);
});

test("an answer keep refuses is returned but never becomes the copy", async () => {
  const w = world();
  const keep = (wire: { readonly n: number }) => wire.n > 0;
  w.script(json({ n: 0 }), json({ n: 1 }));
  expect([await w.load("/a", n, { keep }), await w.load("/b", n, { keep })]).toEqual([0, 1]);
  await w.settle();
  expect(w.puts).toEqual([`${BASE}/b`]);
});

test("a key keeps one copy for every letter case: only the canonical answer writes it, and any case reads it", async () => {
  const w = world();
  const address = (wire: { readonly address: string }) => wire.address;
  // As lib/api asks for an agent: the lowercase key, kept only when the API's address is the one asked for.
  const options = (asked: string) => ({ key: `/agents/${asked.toLowerCase()}`, keep: (wire: { readonly address: string }) => wire.address === asked });
  w.script(json({ address: "0xAbC" }), json({ address: "0xAbC" }));
  // Another case first, so only keep can stop its write: answered, not kept, and no bar to the canonical write after.
  expect(await w.load("/agents/0xABC", address, options("0xABC"))).toBe("0xAbC");
  await w.settle();
  expect(w.puts).toEqual([]);
  expect(await w.load("/agents/0xAbC", address, options("0xAbC"))).toBe("0xAbC");
  await w.settle();
  expect(w.puts).toEqual([`${BASE}/agents/0xabc`]);
  w.script(status(503), status(503));
  expect(await w.load("/agents/0xabc", address, options("0xabc"))).toBe("0xAbC");
  expect(w.asked.at(-1)).toBe(`${BASE}/agents/0xabc`);
});

test("one isolate writes a copy at most once a minute", async () => {
  const w = world();
  w.script(json({ n: 1 }), json({ n: 2 }), json({ n: 3 }));
  await w.load("/stats", n);
  await w.load("/stats", n);
  w.tick(WRITE_EVERY_MS);
  await w.load("/stats", n);
  await w.settle();
  expect(w.puts).toEqual([`${BASE}/stats`, `${BASE}/stats`]);
  expect(await w.kept.get(`${BASE}/stats`)?.json()).toEqual({ n: 3 });
});

test("after a failure the next read asks at once, and while it does the others keep to their copies", async () => {
  const w = world();
  w.seed("/stats", { n: 1 });
  w.script(timeout());
  expect(await w.load("/stats", n)).toBe(1);
  const back = Promise.withResolvers<Response>();
  w.script({ answer: back.promise });
  const probe = w.load("/stats", n);
  // Every path keeps to its copy meanwhile, or to nothing where none is kept.
  expect([await w.load("/stats", n), await w.load("/leaderboard", n), w.asked.length]).toEqual([1, undefined, 2]);
  back.resolve(respond({ n: 2 }));
  expect(await probe).toBe(2);
  // Back: reads ask together again.
  w.script(json({ n: 3 }), json({ n: 4 }));
  expect([await Promise.all([w.load("/stats", n), w.load("/stats", n)]), w.asked.length]).toEqual([[3, 4], 4]);
});

test("a probe that fails keeps one read at a time for another 10 s; once they pass, every read asks", async () => {
  const w = world();
  w.seed("/stats", { n: 1 });
  w.script(timeout());
  await w.load("/stats", n);
  w.tick(BREAK_MS - 1);
  w.script(timeout());
  expect(await w.load("/stats", n)).toBe(1);
  // Past the first failure's 10 s, inside the probe's: the others still keep to copies while one asks.
  const held = Promise.withResolvers<Response>();
  w.script({ answer: held.promise });
  const probe = w.load("/stats", n);
  expect([await w.load("/stats", n), w.asked.length]).toEqual([1, 3]);
  held.reject(new DOMException("The operation timed out.", "TimeoutError"));
  expect(await probe).toBe(1);
  w.tick(BREAK_MS);
  w.script(json({ n: 2 }), json({ n: 3 }));
  expect([await Promise.all([w.load("/stats", n), w.load("/stats", n)]), w.asked.length]).toEqual([[2, 3], 5]);
});

test("a probe that never comes back holds the others off for its lease, not for good", async () => {
  const w = world();
  w.seed("/stats", { n: 1 });
  w.script(timeout());
  await w.load("/stats", n);
  // As when the probe's request is cancelled mid-read: its finally never runs.
  w.script({ answer: new Promise<Response>(() => {}) });
  void w.load("/stats", n);
  expect([await w.load("/stats", n), w.asked.length]).toEqual([1, 2]);
  // Past the lease, still inside the 10 s: the next read takes the turn.
  w.tick(PROBE_MS);
  w.script(json({ n: 2 }));
  expect([await w.load("/stats", n), w.asked.length]).toEqual([2, 3]);
});

test("a probe whose answer the mapper cannot take gives up its turn", async () => {
  const w = world();
  w.script(status(503), status(503));
  await w.load("/stats", n);
  w.script(json({ old: true }));
  await expect(w.load("/stats", n)).rejects.toThrow("not the shape");
  // Tripped again, still inside that probe's lease: had it kept its turn, the next read would find no copy, not ask.
  w.script(status(503), status(503));
  await w.load("/stats", n);
  w.script(json({ n: 2 }));
  expect([await w.load("/stats", n), w.asked.length]).toEqual([2, 6]);
});

test("a 404 or another 4xx is an answer: the isolate keeps asking", async () => {
  const w = world();
  w.script(status(404), status(400), json({ n: 1 }));
  expect([await w.load("/a", n), await w.load("/b", n), await w.load("/c", n), w.asked.length]).toEqual([null, undefined, 1, 3]);
});

test("without a Cache API, or with one that throws, the answer still comes back", async () => {
  const broken: Deps["store"][] = [
    async () => undefined,
    () => Promise.reject(new Error("no cache")),
    () => {
      throw new Error("no cache");
    },
    async () => ({ match: () => Promise.reject(new Error("broken")), put: () => Promise.reject(new Error("broken")) }),
  ];
  for (const store of broken) {
    const w = world({ store });
    w.script(json({ n: 1 }), status(503), status(503));
    expect([await w.load("/stats", n), await w.load("/stats", n)]).toEqual([1, undefined]);
    // The writes settle quietly: nothing rejects, here or unhandled.
    await w.settle();
  }
});

test("with no request to hold a write open, the answer still comes back and the write still runs", async () => {
  const w = world({
    defer: () => {
      throw new Error("no request");
    },
  });
  w.script(json({ n: 1 }), status(503), status(503));
  expect(await w.load("/stats", n)).toBe(1);
  // The write is not held, so it lands on its own; the failing read after it finds the copy.
  expect(await w.load("/stats", n)).toBe(1);
  expect(w.puts).toEqual([`${BASE}/stats`]);
});
