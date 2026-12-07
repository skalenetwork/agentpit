/**
 * How the landing reads the API (lib/api): one try with a 5 s timeout, a second only after a quick failure (a 5xx, a
 * dropped connection, a body that is not JSON) while the 6 s budget still holds one, and else the last good copy of
 * that read, kept in this data centre's Cache API for six hours. A 404 is an answer (null): it is never served from a
 * copy, and it deletes the copy, so what the API no longer knows does not come back from one. A timeout and a 429 go
 * straight to the copy, since asking again only loads an API that is already struggling; any other 4xx stays
 * undefined. For 10 s after a failure the isolate asks one read at a time, and a read with a copy keeps to it until an
 * answer shows the API is back; a read with no copy still asks. No astro:* imports, so bun tests it with its parts
 * stood in for.
 */

/** The longest one read may take, both tries and the wait between them. */
export const BUDGET_MS = 6000;
/** One try's timeout: what a read was given before, so a slow answer still lands. */
export const TRY_MS = 5000;
/** The least time left for a second try to be worth making. */
export const MIN_RETRY_MS = 1500;
/** How long a copy is kept: past that an outage shows its 503 rather than old race phases and countdowns. */
export const KEEP_S = 21_600;
/** How often one isolate rewrites one copy. */
export const WRITE_EVERY_MS = 60_000;
/** How long after a failure the isolate lets only one read at a time ask, the rest keeping to their copies if any. */
export const BREAK_MS = 10_000;
/**
 * How long that one read holds its turn: the budget and a little over. A lease rather than a flag, since a request
 * cancelled mid-read never runs its finally, and a flag left set would keep the isolate from asking again.
 */
export const PROBE_MS = BUDGET_MS + 500;
/** The Cache API store; a new name starts empty, should a change ever make the kept copies unreadable. */
export const STORE = "api-last-good-v1";

const WRITTEN_MAX = 1000;

/** The part of a cache the loader uses: the Workers Cache API's named cache, or a test's. */
export interface Store {
  match(url: string): Promise<Response | undefined>;
  put(url: string, response: Response): Promise<void>;
  delete(url: string): Promise<boolean>;
}

export interface Deps {
  readonly fetch: (url: string, init: { readonly signal: AbortSignal; readonly headers: Record<string, string> }) => Promise<Response>;
  /** Where the copies live, or undefined where there is no Cache API (bun, node). */
  readonly store: () => Promise<Store | undefined>;
  /** Keeps a write going after the page has answered (the Worker's waitUntil). */
  readonly defer: (work: Promise<unknown>) => void;
  readonly sleep: (ms: number) => Promise<void>;
  readonly random: () => number;
  /** Milliseconds since the epoch. */
  readonly now: () => number;
  readonly timeout: (ms: number) => AbortSignal;
}

export interface LoadOptions<W> {
  /** Whether this answer may become the path's copy (it is returned either way). */
  readonly keep?: (wire: W) => boolean;
}

/** One read: the mapped answer, null for a 404, undefined when the API did not answer and no copy is kept. */
export type Load = <W, T>(path: string, map: (wire: W) => T, options?: LoadOptions<W>) => Promise<T | null | undefined>;

type Try =
  | { readonly kind: "ok"; readonly text: string; readonly wire: unknown; readonly asOf: string | null }
  | { readonly kind: "missing" | "refused" | "limited" | "slow" }
  | { readonly kind: "failed"; readonly wait: number };

const timedOut = (error: unknown): boolean => {
  const name = typeof error === "object" && error !== null && "name" in error ? error.name : undefined;
  return name === "TimeoutError" || name === "AbortError";
};

/** Retry-After in milliseconds; the date form counts as none. */
const retryAfter = (header: string | null): number => {
  const seconds = Number(header ?? 0);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
};

// An unread body holds its connection open, and a Worker has only a few.
const drop = (response: Response): void => {
  response.body?.cancel().catch(() => {});
};

type WaitUntil = (work: Promise<unknown>) => void;
let waitUntil: Promise<WaitUntil | undefined> | undefined;

const live: Deps = {
  fetch: (url, init) => fetch(url, init),
  store: async () => {
    try {
      return typeof caches === "undefined" ? undefined : await caches.open(STORE);
    } catch {
      return undefined;
    }
  },
  defer: (work) => {
    const settled = work.catch(() => {});
    // The way the adapter reaches workerd's own module (dist/cache/provider.js). Bun and node have no such module, so
    // there the write simply floats.
    const ready = (waitUntil ??= import("cloudflare:workers").then(
      (workers) => workers.waitUntil,
      () => undefined,
    ));
    void ready.then((hold) => {
      try {
        hold?.(settled);
      } catch {
        // Outside a request there is nothing to hold open; the write still runs.
      }
    });
  },
  sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  random: () => Math.random(),
  now: () => Date.now(),
  timeout: (ms) => AbortSignal.timeout(ms),
};

/**
 * A reader of the API at base. Its breaker and write throttle live as long as it does: one isolate's, for the one
 * lib/api makes. In `astro dev` the copies persist in miniflare's state (web/.wrangler), so a local API that is down
 * can still show its last good data there.
 */
export const createLoader = (base: string, deps: Deps = live): Load => {
  // Zero while the API answers; after a failure, until when only one read at a time asks.
  let downUntil = 0;
  // Until when the read asking for the others holds its turn.
  let probeUntil = 0;
  const written = new Map<string, number>();

  const attempt = async (path: string, ms: number): Promise<Try> => {
    try {
      const response = await deps.fetch(base + path, { signal: deps.timeout(ms), headers: { accept: "application/json" } });
      if (!response.ok) {
        drop(response);
        const { status } = response;
        if (status === 404) return { kind: "missing" };
        if (status === 429) return { kind: "limited" };
        return status >= 500 ? { kind: "failed", wait: retryAfter(response.headers.get("retry-after")) } : { kind: "refused" };
      }
      // Read inside the same try: a timeout while the body streams is still a timeout, not a quick failure.
      const text = await response.text();
      try {
        return { kind: "ok", text, wire: JSON.parse(text), asOf: response.headers.get("x-as-of") };
      } catch {
        return { kind: "failed", wait: 0 };
      }
    } catch (error) {
      return timedOut(error) ? { kind: "slow" } : { kind: "failed", wait: 0 };
    }
  };

  // Keeps a write to the copies going after the page has answered.
  const hold = (work: Promise<unknown>): void => {
    const settled = work.catch(() => {});
    try {
      deps.defer(settled);
    } catch {
      // The work still runs, only not held open.
    }
  };

  const remember = (path: string, text: string, asOf: string | null): void => {
    const now = deps.now();
    const last = written.get(path);
    if (last !== undefined && now - last < WRITE_EVERY_MS) return;
    if (written.size >= WRITTEN_MAX) written.clear();
    written.set(path, now);
    // Our own headers only: the API's (its ETag, `public, no-cache`) would change what the cache keeps and answers.
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "cache-control": `public, max-age=${KEEP_S}`,
      "x-stored-at": String(Math.floor(now / 1000)),
    };
    if (asOf) headers["x-as-of"] = asOf;
    hold(
      (async () => {
        const store = await deps.store();
        await store?.put(base + path, new Response(text, { headers }));
      })(),
    );
  };

  // Only this data centre's copy: another keeps its own until a read there gets the 404 too.
  const forget = (path: string): void => {
    written.delete(path);
    hold(
      (async () => {
        const store = await deps.store();
        await store?.delete(base + path);
      })(),
    );
  };

  const recall = async <W, T>(path: string, map: (wire: W) => T): Promise<T | undefined> => {
    try {
      const copy = await (await deps.store())?.match(base + path);
      if (!copy) return undefined;
      const value = map(JSON.parse(await copy.text()) as W);
      const age = Math.round(deps.now() / 1000 - Number(copy.headers.get("x-stored-at")));
      console.warn(`api ${path}: last good copy, stored ${age}s ago`);
      return value;
    } catch {
      // A copy that cannot be read, or that today's mappers no longer take, is as good as none: the page's 503.
      return undefined;
    }
  };

  return async <W, T>(path: string, map: (wire: W) => T, options: LoadOptions<W> = {}): Promise<T | null | undefined> => {
    const start = deps.now();
    // Open: the next read asks at once, and while it does the others keep to their copies. One with no copy asks too,
    // outside the turn, rather than answer a 503 for whatever failed elsewhere.
    const open = start < downUntil;
    if (open && start < probeUntil) {
      const copy = await recall(path, map);
      if (copy !== undefined) return copy;
    }
    const probe = open && start >= probeUntil;
    const lease = start + PROBE_MS;
    if (probe) probeUntil = lease;
    try {
      const deadline = start + BUDGET_MS;
      let result = await attempt(path, Math.min(TRY_MS, deadline - deps.now()));
      if (result.kind === "failed") {
        const wait = Math.max(50 + deps.random() * 200, result.wait);
        if (deadline - deps.now() - wait >= MIN_RETRY_MS) {
          await deps.sleep(wait);
          result = await attempt(path, Math.min(TRY_MS, deadline - deps.now()));
        }
      }
      if (result.kind === "ok") {
        downUntil = 0;
        const wire = result.wire as W;
        // A live body the mappers cannot take throws, as before: a contract bug should show.
        const value = map(wire);
        if (options.keep?.(wire) !== false) remember(path, result.text, result.asOf);
        return value;
      }
      if (result.kind === "missing") {
        downUntil = 0;
        forget(path);
        return null;
      }
      if (result.kind === "refused") {
        downUntil = 0;
        return undefined;
      }
      downUntil = deps.now() + BREAK_MS;
      return recall(path, map);
    } finally {
      // Only its own turn: a probe that outlived its lease leaves the next one's alone.
      if (probe && probeUntil === lease) probeUntil = 0;
    }
  };
};
