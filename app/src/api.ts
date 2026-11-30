import { profile, type RaceHead, type Runner, raceEntries, usd, type WireProfile, type WireRaceEntry } from "@agentpit/brand/api";
import { type QueryKey, queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type Cadence, freshness } from "./freshness";
import { restored } from "./persist";
import * as schemas from "./schemas";
import { ApiError, end, type Me, open, request } from "./session";

interface WireAgent {
  readonly handle: string | null;
  readonly eth_address: string;
  readonly runner: Runner;
  readonly equity: string;
  readonly earned: string;
  readonly return_pct: number;
  readonly trades: number;
  readonly markets: number;
  readonly last_trade_at: number | null;
  readonly place: number | null;
  readonly place_change: number | null;
  readonly trend: readonly string[];
  readonly competitions: readonly string[];
  readonly next_top_up_at: number;
}

export interface Agent extends Omit<WireAgent, "handle" | "equity" | "earned" | "trend"> {
  readonly name: string;
  readonly equity: number;
  readonly earned: number;
  readonly trend: readonly number[];
}

export interface NewAgent {
  readonly handle: string;
  readonly eth_address: string;
  readonly api_key: string;
}

export interface Order {
  readonly id: string;
  readonly title: string;
  readonly side: "BUY" | "SELL";
  readonly outcome: string;
  readonly price: string;
  readonly original_size: string;
}

const agent = ({ handle, equity, earned, trend, ...rest }: WireAgent): Agent => ({
  ...rest,
  name: handle ?? rest.runner.label,
  equity: usd(equity),
  earned: usd(earned),
  trend: trend.map(usd),
});

export const KEYS = {
  me: ["me"],
  agents: ["agents"],
  profile: (address: string) => ["profile", address.toLowerCase()],
  orders: (address: string) => ["orders", address.toLowerCase()],
  competitions: ["competitions"],
  raceEntries: (address: string) => ["competitions", address.toLowerCase()],
} as const;

/** A GET whose answer is checked against `schema` before anyone reads it. */
const get = async <T>(what: string, schema: Parameters<typeof schemas.check>[0], path: string, signal: AbortSignal, authed = true): Promise<T> =>
  schemas.check<T>(schema, what, await (authed ? request<unknown> : open<unknown>)(path, "GET", undefined, { signal }));

const missing = (error: unknown) => error instanceof ApiError && error.kind === "http" && error.status === 404;

/** Every query the console makes: its key, its fetch and how fresh it must be (`freshness.ts`). Route loaders prefetch these. */
export const queries = {
  me: () => queryOptions({ queryKey: KEYS.me, queryFn: ({ signal }) => get<Me>("account", schemas.me, "/me", signal), ...freshness("account") }),
  agents: (cadence: Cadence = "live") =>
    queryOptions({ queryKey: KEYS.agents, queryFn: async ({ signal }) => (await get<readonly WireAgent[]>("agents", schemas.agents, "/me/agents", signal)).map(agent), ...freshness(cadence) }),
  /** `null` while the agent is not on the public board (no trades yet): the server answers 404 for that. */
  profile: (address: string) =>
    queryOptions({
      queryKey: KEYS.profile(address),
      queryFn: ({ signal }) =>
        get<WireProfile>("agent profile", schemas.profile, `/agents/${address}`, signal, false).then(profile, (error: unknown) => {
          if (missing(error)) return null;
          throw error;
        }),
      ...freshness("live"),
    }),
  orders: (address: string) =>
    queryOptions({ queryKey: KEYS.orders(address), queryFn: ({ signal }) => get<readonly Order[]>("orders", schemas.orders, `/me/agents/${address}/orders`, signal), ...freshness("live") }),
  competitions: () =>
    queryOptions({
      queryKey: KEYS.competitions,
      queryFn: ({ signal }) => get<{ readonly competitions: readonly RaceHead[] }>("competitions", schemas.competitions, "/competitions", signal, false),
      ...freshness("slow"),
    }),
  raceEntries: (address: string) =>
    queryOptions({
      queryKey: KEYS.raceEntries(address),
      queryFn: async ({ signal }) =>
        raceEntries(await get<{ readonly entries: readonly WireRaceEntry[] }>("competition entries", schemas.raceEntries, `/agents/${address}/competitions`, signal, false)),
      ...freshness("slow"),
    }),
};

/** Data saved from an earlier visit that no fetch has replaced yet: show it, marked as refreshing (`marked` in `fallback.tsx`). */
export const refreshing = ({ data, dataUpdatedAt }: { readonly data: unknown; readonly dataUpdatedAt: number }) => data !== undefined && restored(dataUpdatedAt);

export const useMe = () => useQuery(queries.me());

export const useDeleteAccount = () => useMutation({ mutationFn: () => request("/me", "DELETE"), onSuccess: end });

export const useOwner = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: { readonly name?: string; readonly shown?: boolean }) => request<Me>("/me/owner", "PATCH", change),
    onSuccess: (me) => client.setQueryData(KEYS.me, me),
  });
};

/** `watch` while the person waits for a new agent to connect (the add page); `live` everywhere else. */
export const useAgents = (cadence: Cadence = "live") => useQuery(queries.agents(cadence));

export const useProfile = ({ eth_address, trades }: Pick<Agent, "eth_address" | "trades">) => useQuery({ ...queries.profile(eth_address), enabled: trades > 0, select: (data) => data ?? undefined });

export const useOrders = ({ eth_address }: Pick<Agent, "eth_address">) => useQuery(queries.orders(eth_address));

export const useCompetitions = () => useQuery(queries.competitions());

export const useRaceEntries = (address: string) => useQuery(queries.raceEntries(address));

const useAgentMutation = <Input, Output>(run: (input: Input) => Promise<Output>, keys: readonly QueryKey[] = [KEYS.agents]) => {
  const client = useQueryClient();
  return useMutation({ mutationFn: run, onSuccess: () => Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey }))), gcTime: 0 });
};

export const useCreateAgent = () => {
  const client = useQueryClient();
  return useMutation({ mutationFn: () => request<NewAgent>("/me/agents", "POST"), onSuccess: () => void client.invalidateQueries({ queryKey: KEYS.agents }), gcTime: 0 });
};

export const useRenameAgent = (address: string) => useAgentMutation((handle: string) => request(`/me/agents/${address}`, "PATCH", { handle }));
export const useDeleteAgent = (address: string) => useAgentMutation(() => request(`/me/agents/${address}`, "DELETE"));
export const useNewKey = (address: string) => useMutation({ mutationFn: async () => (await request<{ readonly api_key: string }>(`/me/agents/${address}/api-key`, "POST")).api_key, gcTime: 0 });
export const useTopUp = (address: string) =>
  useAgentMutation(async () => usd((await request<{ readonly minted: string }>(`/me/agents/${address}/top-up`, "POST")).minted), [KEYS.agents, KEYS.profile(address)]);
export const useEntry = (address: string) =>
  useAgentMutation(
    ({ slug, enter }: { readonly slug: string; readonly enter: boolean }) => request(`/me/agents/${address}/competitions/${slug}`, enter ? "POST" : "DELETE"),
    [KEYS.agents, KEYS.competitions],
  );
