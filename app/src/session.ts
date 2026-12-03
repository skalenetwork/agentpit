const ACCESS = "agentpit.access_token";
const REFRESH = "agentpit.refresh_token";
const LOCK = "agentpit.refresh";

export interface Me {
  readonly user_id: string;
  readonly email: string | null;
  readonly created_at: number;
  readonly show_owner: boolean;
  readonly owner_name: string | null;
}

export interface Session {
  readonly access_token: string;
  readonly refresh_token: string | null;
}

/**
 * Why a call failed. `http` carries the server's status; the rest have status 0:
 * `network` (no answer), `timeout` (no answer in time), `invalid` (an answer of
 * the wrong shape) and `session` (the session could not be renewed for now, so
 * it is still there and worth retrying).
 */
export type ErrorKind = "http" | "network" | "timeout" | "invalid" | "session";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string | null = null,
    readonly kind: ErrorKind = "http",
    readonly retryAfter: number | null = null,
    /** The machine-readable `code` of the API's error envelope, when it sent one. */
    readonly code: string | null = null,
  ) {
    super(detail ?? (kind === "http" ? `Request failed: ${status}` : `Request failed: ${kind}`));
    this.name = "ApiError";
  }
}

/** Worth asking again later: no answer, a server fault, a rate limit, or a session that could not be renewed yet. */
export const transient = (error: unknown) =>
  error instanceof ApiError && (error.kind === "network" || error.kind === "timeout" || error.kind === "session" || error.status >= 500 || error.status === 429 || error.status === 408);

/** The session is gone for good: the server refused it and it was cleared. */
export const ended = (error: unknown) => error instanceof ApiError && error.kind === "http" && error.status === 401;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface Env {
  readonly base: string;
  readonly storage: () => Store;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Runs `task` while no other tab runs one under the same name. */
  readonly lock: <T>(name: string, task: () => Promise<T>) => Promise<T>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly random: () => number;
  readonly now: () => number;
  /** A GET with no answer after this long fails as `timeout`. Writes never time out: they may have happened. */
  readonly timeout: number;
}

export const RETRIES = 4;
const BACKOFF = 500;
const CEILING = 30_000;
/** Renew this long before the access token says it expires. */
const SKEW = 30;

const backoff = (attempt: number, random: number, retryAfter: number | null) => Math.min(CEILING, Math.max(BACKOFF * 2 ** attempt * (0.5 + random / 2), (retryAfter ?? 0) * 1000));

const claims = (token: string | null): { readonly sub?: unknown; readonly exp?: unknown } | null => {
  const part = token?.split(".")[1];
  if (!part) return null;
  try {
    return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return null;
  }
};

const subject = (token: string | null) => {
  const sub = claims(token)?.sub;
  return typeof sub === "string" ? sub : null;
};

const seconds = (value: unknown) => {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * An error answer, read from the API's envelope `{code, message, detail, retry_after}`.
 * `retry_after` in the body comes first: cross-origin, the `Retry-After` header is
 * only readable when CORS exposes it, so the header is the fallback.
 */
export const failure = async (response: Response) => {
  const body = await response.json().then(
    (parsed: unknown) => (parsed !== null && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}),
    () => ({}) as Record<string, unknown>,
  );
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  return new ApiError(response.status, text(body.detail) ?? text(body.message), "http", seconds(body.retry_after) ?? seconds(response.headers.get("Retry-After")), text(body.code));
};

export interface Options {
  readonly signal?: AbortSignal;
}

/** Aborts when either does. `AbortSignal.any` is missing before Firefox 124 and Safari 17.4. */
const either = (a: AbortSignal, b: AbortSignal) => {
  if (typeof AbortSignal.any === "function") return AbortSignal.any([a, b]);
  const both = new AbortController();
  const stop = (source: AbortSignal) => () => both.abort(source.reason);
  for (const source of [a, b]) {
    if (source.aborted) both.abort(source.reason);
    else source.addEventListener("abort", stop(source), { once: true });
  }
  return both.signal;
};

export const createSession = (env: Env) => {
  const changes = new EventTarget();
  const get = (key: string) => env.storage().getItem(key);
  const put = (key: string, value: string | null) => (value ? env.storage().setItem(key, value) : env.storage().removeItem(key));

  /** Who is signed in, as far as listeners care: nobody, or a subject (or an opaque token when it has none). */
  const identity = () => {
    const access = get(ACCESS);
    const refresh = get(REFRESH);
    return access === null && refresh === null ? null : (subject(access) ?? "signed-in");
  };
  let known = identity();
  /** Tells listeners when someone signs in, signs out or a different person signs in; a routine token rotation is not news. */
  const sync = () => {
    const next = identity();
    if (next === known) return;
    known = next;
    changes.dispatchEvent(new Event("change"));
  };

  const set = (access: string | null, refresh: string | null) => {
    put(ACCESS, access);
    put(REFRESH, refresh);
    sync();
  };

  const subscribe = (listener: () => void) => {
    changes.addEventListener("change", listener);
    return () => changes.removeEventListener("change", listener);
  };
  const signedIn = () => get(ACCESS) !== null || get(REFRESH) !== null;
  const start = (session: Session) => set(session.access_token, session.refresh_token ?? get(REFRESH));
  const end = () => set(null, null);
  /** For a `storage` event from another tab: only the two token keys matter. */
  const onStorage = (key: string | null) => {
    if (key === null || key === ACCESS || key === REFRESH) sync();
  };

  /** Set when a token fresh from the server already reads as expired: this device's clock is off, so expiry is left to the server's 401. */
  let skewed = false;
  const expired = (token: string) => {
    const exp = claims(token)?.exp;
    return !skewed && typeof exp === "number" && exp - SKEW <= env.now() / 1000;
  };

  /** `deadline`: fail as `timeout` after `env.timeout`. Only for calls that are safe to repeat. */
  const send = async (path: string, method: string, body: unknown, token: string | null, signal: AbortSignal | undefined, deadline = method === "GET") => {
    const timer = deadline ? AbortSignal.timeout(env.timeout) : undefined;
    const combined = signal && timer ? either(signal, timer) : (signal ?? timer);
    try {
      return await env.fetch(`${env.base}${path}`, {
        method,
        headers: { Accept: "application/json", ...(body !== undefined && { "Content-Type": "application/json" }), ...(token && { Authorization: `Bearer ${token}` }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        ...(combined && { signal: combined }),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      if (timer?.aborted) throw new ApiError(0, null, "timeout");
      // fetch reports "no answer" as a TypeError in every browser; anything else is a bug and stays one.
      if (error instanceof TypeError) throw new ApiError(0, null, "network");
      throw error;
    }
  };

  const parse = async <T>(response: Response): Promise<T> => {
    if (!response.ok) throw await failure(response);
    if (response.status === 204) return undefined as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError(response.status, null, "invalid");
    }
  };

  const open = async <T = unknown>(path: string, method = "GET", body?: unknown, options: Options = {}) => parse<T>(await send(path, method, body, null, options.signal));

  const gone = () => new ApiError(401, null, "http");

  /**
   * Swap the refresh token for a new access token, under a lock shared by every
   * tab so only one of them asks. `stale` is the access token that was refused:
   * if storage already holds a different one, another tab (or an earlier call)
   * renewed it and that one is used. Only a refusal from the server ends the
   * session; no answer, a 5xx or a 429 is retried with backoff and then reported
   * as `session`, leaving the session in place.
   */
  const renewLocked = async (stale: string | null) => {
    const access = get(ACCESS);
    const refresh = get(REFRESH);
    if (access !== null && access !== stale && !expired(access)) return access;
    if (refresh === null) {
      if (access !== null) end();
      throw gone();
    }
    for (let attempt = 0; ; attempt++) {
      try {
        // Safe to give up on and repeat: a refresh that never answers must not hold every tab's lock forever.
        const session = await parse<Session>(await send("/auth/refresh", "POST", { refresh_token: refresh }, null, undefined, true));
        const now = get(REFRESH);
        if (now !== refresh) {
          // Signed out, or renewed by a tab that had no lock, while this one was asking.
          const theirs = get(ACCESS);
          if (now === null || theirs === null) throw gone();
          return theirs;
        }
        start(session);
        if (expired(session.access_token)) skewed = true;
        return session.access_token;
      } catch (error) {
        if (ended(error) && get(REFRESH) === null) throw error;
        if (!transient(error)) {
          const now = get(REFRESH);
          const theirs = get(ACCESS);
          // Refused because another tab already used this refresh token and stored the next one.
          if (now !== null && now !== refresh && theirs !== null) return theirs;
          if (now !== null) end();
          throw gone();
        }
        if (attempt + 1 >= RETRIES) throw new ApiError(0, null, "session");
        await env.sleep(backoff(attempt, env.random(), error instanceof ApiError ? error.retryAfter : null));
      }
    }
  };

  let renewing: Promise<string> | undefined;
  const renew = (stale: string | null) => {
    renewing ??= env
      .lock(LOCK, () => renewLocked(stale))
      .finally(() => {
        renewing = undefined;
      });
    return renewing;
  };

  /**
   * An authenticated call. An access token that has expired is renewed first;
   * one the server refuses is renewed once and the call replayed. Nothing here
   * retries a call that may have run: that is the caller's decision.
   */
  const request = async <T = unknown>(path: string, method = "GET", body?: unknown, options: Options = {}) => {
    let token = get(ACCESS);
    if (token === null && get(REFRESH) === null) throw gone();
    if (token === null || expired(token)) token = await renew(token);
    const response = await send(path, method, body, token, options.signal);
    if (response.status !== 401) return parse<T>(response);
    const fresh = await renew(token);
    const replay = await send(path, method, body, fresh, options.signal);
    if (replay.status === 401 && get(ACCESS) === fresh) end();
    return parse<T>(replay);
  };

  return { subscribe, signedIn, start, end, open, request, renew, onStorage, identity };
};

/** How long a tab waits for another tab's refresh before refreshing on its own (safe: a tab adopts a token rotated under it). */
const LOCK_WAIT = 20_000;

const webLock = async <T>(name: string, task: () => Promise<T>): Promise<T> => {
  if (typeof navigator === "undefined" || !navigator.locks) return task();
  let started = false;
  try {
    return await navigator.locks.request(name, { signal: AbortSignal.timeout(LOCK_WAIT) }, () => {
      started = true;
      return task();
    });
  } catch (error) {
    if (started) throw error;
    return task();
  }
};

/** Where tokens live when the browser offers no `localStorage` (tests, some locked-down browsers): this tab only. */
export const memoryStore = (): Store => {
  const values = new Map<string, string>();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value), removeItem: (key) => void values.delete(key) };
};

const fallback = memoryStore();

const session = createSession({
  base: (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/+$/, ""),
  storage: () => globalThis.localStorage ?? fallback,
  // `bun run demo` answers from fixtures in the browser (src/demo.ts); other builds fold this check away and never load it.
  fetch: (url, init) =>
    import.meta.env.MODE === "demo"
      ? import("./demo").then(({ answer }) => {
          const { pathname, search } = new URL(url);
          return answer(`${pathname}${search}`, init.method ?? "GET", typeof init.body === "string" ? JSON.parse(init.body) : undefined);
        })
      : fetch(url, init),
  lock: webLock,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: Math.random,
  now: Date.now,
  timeout: 15_000,
});

if (typeof window !== "undefined") window.addEventListener("storage", (event) => session.onStorage(event.key));

export const { subscribe, signedIn, start, end, open, request, identity } = session;
