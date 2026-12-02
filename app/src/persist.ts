import type { DehydratedState, Query, QueryClient, QueryKey } from "@tanstack/react-query";
import { type PersistedClient, type Persister, persistQueryClientRestore, persistQueryClientSubscribe } from "@tanstack/react-query-persist-client";

/**
 * The console's cache, saved in this browser so a returning person sees their
 * agents at once instead of a loading screen. What is saved: the person, the
 * agent list, the competitions, and each agent's public profile and
 * competition entries (the most recent `AGENTS_KEPT` agents). Never orders,
 * never anything that failed.
 *
 * Saved data belongs to one build and one signed-in person (`buster`): a new
 * deploy or a different person starts empty. Signing out wipes it.
 *
 * Restored numbers are shown at once but are not current: `restored()` says
 * so until a fetch lands, and every restored query refetches on first use.
 */

export const KEY = "agentpit.cache";
export const MAX_AGE = 24 * 60 * 60_000;
export const AGENTS_KEPT = 10;
/** Saves at most this often: polling updates the cache every few seconds. */
const DELAY = 1000;

/** When this page loaded. Anything the cache holds from before then came from storage. */
export const BOOT = Date.now();

/** True for data that came from storage and has not been fetched since. */
export const restored = (dataUpdatedAt: number) => dataUpdatedAt > 0 && dataUpdatedAt < BOOT;

type Saved = Pick<Query, "queryKey" | "state">;

/** Keys like `["profile", address]`: one agent's data. */
const perAgent = (queryKey: QueryKey) => queryKey.length === 2 && typeof queryKey[1] === "string";

/** Which queries are worth saving. */
export const keep = ({ queryKey, state }: Saved) => {
  if (state.status !== "success") return false;
  const [root] = queryKey;
  if (queryKey.length === 1) {
    // An empty list sends the person to the add page: never do that from memory.
    if (root === "agents") return Array.isArray(state.data) && state.data.length > 0;
    return root === "me" || root === "competitions";
  }
  return perAgent(queryKey) && (root === "profile" || root === "competitions");
};

/** Keeps per-agent entries for the `cap` agents updated most recently. */
export const trim = (state: DehydratedState, cap = AGENTS_KEPT): DehydratedState => {
  const recent = state.queries.filter(({ queryKey }) => perAgent(queryKey)).toSorted((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
  const kept = new Set([...new Set(recent.map(({ queryKey }) => queryKey[1]))].slice(0, cap));
  return { ...state, queries: state.queries.filter(({ queryKey }) => !perAgent(queryKey) || kept.has(queryKey[1])) };
};

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface PersistEnv {
  readonly storage: () => Store;
  /** Changes with every deploy, so data saved by an older build is never read. */
  readonly build: string;
  /** Who is signed in (`session.identity`), or `null` for nobody. */
  readonly identity: () => string | null;
  readonly delay?: number;
}

export const createPersistence = ({ storage, build, identity, delay = DELAY }: PersistEnv) => {
  const buster = () => {
    const who = identity();
    return who === null ? null : `${build}:${who}`;
  };

  let pending: PersistedClient | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Writes the latest snapshot, unless it was taken for someone who is no longer signed in. */
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    const next = pending;
    pending = undefined;
    if (!next || next.buster !== buster()) return;
    try {
      storage().setItem(KEY, JSON.stringify({ ...next, clientState: trim(next.clientState) }));
    } catch {
      // Storage full or blocked: the console works the same, it just starts cold next time.
    }
  };

  const persister: Persister = {
    persistClient: (client) => {
      pending = client;
      timer ??= setTimeout(flush, delay);
    },
    restoreClient: () => {
      try {
        const raw = storage().getItem(KEY);
        return raw ? (JSON.parse(raw) as PersistedClient) : undefined;
      } catch {
        return undefined;
      }
    },
    removeClient: () => {
      pending = undefined;
      try {
        storage().removeItem(KEY);
      } catch {
        // Nothing saved, nothing to remove.
      }
    },
  };

  const options = (queryClient: QueryClient) => ({
    queryClient,
    persister,
    maxAge: MAX_AGE,
    buster: buster() ?? "",
    dehydrateOptions: { shouldDehydrateQuery: keep, shouldDehydrateMutation: () => false },
  });

  let stop = () => {};

  return {
    persister,
    /** Writes now what would be written within a second, e.g. as the page is closed. */
    flush,
    /**
     * Fills `client` with what this person had last time (no-op when nothing
     * matches), marks it all for refetch on first use, then saves changes.
     */
    start: async (queryClient: QueryClient) => {
      await persistQueryClientRestore(options(queryClient)).catch(() => undefined);
      await queryClient.invalidateQueries({ predicate: ({ state }) => restored(state.dataUpdatedAt), refetchType: "none" });
      stop();
      stop = persistQueryClientSubscribe(options(queryClient));
    },
    /** Someone else, or nobody, is signed in now: forget everything and save only under the new identity. */
    reset: (queryClient: QueryClient) => {
      stop();
      queryClient.clear();
      persister.removeClient();
      stop = persistQueryClientSubscribe(options(queryClient));
    },
  };
};
