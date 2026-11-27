import type { Query } from "@tanstack/react-query";
import { transient } from "./session";

/**
 * How fresh each kind of data must be. Every query names one cadence and this
 * file alone decides what that means, so when live data arrives by push
 * instead of polling, only `POLL` changes (to `false` for pushed cadences) and
 * the stream writes into the cache with `setQueryData`.
 *
 * - `live`: an agent's own numbers, orders and bets. They move with trades.
 * - `slow`: competitions and standings. They move by the minute.
 * - `account`: the signed-in person. Changes only when they change it here.
 * - `watch`: something the person is waiting on right now, such as a new
 *   agent connecting from the add page.
 *
 * Polling stops while the tab is hidden (react-query's default) and a query is
 * refetched as soon as the tab is shown again or the network comes back.
 */
export type Cadence = "live" | "slow" | "account" | "watch";

export const STALE: Readonly<Record<Cadence, number>> = { live: 10_000, slow: 30_000, account: 5 * 60_000, watch: 0 };
export const POLL: Readonly<Record<Cadence, number | false>> = { live: 15_000, slow: 60_000, account: false, watch: 3_000 };

/** A query whose last attempt failed is tried again on this beat, whatever its cadence, so a screen recovers without a reload. */
export const RECOVER = 10_000;

export const RETRIES = 3;

/** Ask again only when asking again can help: never for a refusal, a 404 or an answer of the wrong shape. */
export const retry = (failures: number, error: unknown) => failures < RETRIES && transient(error);

export const retryDelay = (failures: number) => Math.min(1000 * 2 ** failures, 8000);

export const interval = (cadence: Cadence) => (query: Pick<Query, "state">) => (query.state.status === "error" && transient(query.state.error) ? RECOVER : POLL[cadence]);

export const freshness = (cadence: Cadence) => ({ staleTime: STALE[cadence], refetchInterval: interval(cadence) }) as const;
