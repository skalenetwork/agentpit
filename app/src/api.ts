import { profile, type RaceHead, type Runner, raceEntries, usd, type WireProfile, type WireRaceEntry } from "@agentpit/brand/api";
import { type QueryClient, type QueryKey, queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type Cadence, freshness } from "./freshness";
import * as optimistic from "./optimistic";
import { restored } from "./persist";
import * as schemas from "./schemas";
import { ApiError, end, type Me, open, request } from "./session";

export interface WireAgent {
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

export const agent = ({ handle, equity, earned, trend, ...rest }: WireAgent): Agent => ({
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

/**
 * The account as the console keeps it: the fields of `schemas.me` and nothing
 * else. Every write to `KEYS.me` goes through here, so an API key in the
 * server's reply never reaches the cache or the copy saved in this browser.
 */
export const account = (data: unknown): Me => schemas.check<Me>(schemas.me, "account", data);

/** Every query the console makes: its key, its fetch and how fresh it must be (`freshness.ts`). Route loaders prefetch these. */
export const queries = {
  me: () => queryOptions({ queryKey: KEYS.me, queryFn: async ({ signal }) => account(await request<unknown>("/me", "GET", undefined, { signal })), ...freshness("account") }),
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
    mutationFn: async (change: { readonly name?: string; readonly shown?: boolean }) => account(await request<unknown>("/me/owner", "PATCH", change)),
    onSuccess: (me) => client.setQueryData(KEYS.me, me),
  });
};

/** `watch` while the person waits for a new agent to connect (the add page); `live` everywhere else. */
export const useAgents = (cadence: Cadence = "live") => useQuery(queries.agents(cadence));

export const useProfile = ({ eth_address, trades }: Pick<Agent, "eth_address" | "trades">) => useQuery({ ...queries.profile(eth_address), enabled: trades > 0, select: (data) => data ?? undefined });

export const useOrders = ({ eth_address }: Pick<Agent, "eth_address">) => useQuery(queries.orders(eth_address));

export const useCompetitions = () => useQuery(queries.competitions());

export const useRaceEntries = (address: string) => useQuery(queries.raceEntries(address));

/** Paper money an agent starts with, and what a top-up brings its equity back to. */
export const GRANT = 100_000;

type Guess<Input> = (agents: readonly Agent[], input: Input, client: QueryClient) => readonly Agent[] | undefined;

/**
 * A change to one of the person's agents. `guess` shows it in the agent list
 * at once; a refusal puts the list back as it was. Either way the affected
 * queries are refetched in the background: nothing waits on that, so the
 * button that started it is free again as soon as the server answers.
 */
const useAgentMutation = <Input, Output>(
  run: (input: Input) => Promise<Output>,
  guess: Guess<Input>,
  keys: readonly QueryKey[] = [KEYS.agents],
  confirm?: (client: QueryClient, output: Output, before: readonly Agent[] | undefined) => void,
) => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onMutate: async (input: Input) => {
      // A poll landing now would overwrite the guess with the old list.
      await client.cancelQueries({ queryKey: KEYS.agents });
      const before = client.getQueryData<readonly Agent[]>(KEYS.agents);
      if (before) client.setQueryData(KEYS.agents, guess(before, input, client));
      return { before };
    },
    onError: (_error, _input, result) => {
      if (result?.before) client.setQueryData(KEYS.agents, result.before);
    },
    onSuccess: (output, _input, result) => confirm?.(client, output, result?.before),
    onSettled: () => {
      for (const queryKey of keys) void client.invalidateQueries({ queryKey });
    },
    gcTime: 0,
  });
};

export const useCreateAgent = () => {
  const client = useQueryClient();
  return useMutation({ mutationFn: () => request<NewAgent>("/me/agents", "POST"), onSuccess: () => void client.invalidateQueries({ queryKey: KEYS.agents }), gcTime: 0 });
};

export const useRenameAgent = (address: string) =>
  useAgentMutation(
    (handle: string) => request(`/me/agents/${address}`, "PATCH", { handle }),
    (agents, handle) => optimistic.renamed(agents, address, handle),
  );

/** The page leaves for the list at once; if the server refuses, the agent reappears there. */
export const useDeleteAgent = (address: string) =>
  useAgentMutation(
    () => request(`/me/agents/${address}`, "DELETE"),
    (agents) => optimistic.removed(agents, address),
    [KEYS.agents],
    (client) => {
      for (const queryKey of [KEYS.profile(address), KEYS.orders(address), KEYS.raceEntries(address)]) client.removeQueries({ queryKey, exact: true });
    },
  );

export const useNewKey = (address: string) => useMutation({ mutationFn: async () => (await request<{ readonly api_key: string }>(`/me/agents/${address}/api-key`, "POST")).api_key, gcTime: 0 });

/** Shows equity back at `GRANT` at once, then exactly what the server added. */
export const useTopUp = (address: string) =>
  useAgentMutation(
    async () => usd((await request<{ readonly minted: string }>(`/me/agents/${address}/top-up`, "POST")).minted),
    (agents) => optimistic.toppedUp(agents, address, GRANT),
    [KEYS.agents, KEYS.profile(address)],
    (client, amount, before) => {
      const equity = before?.find((agent) => agent.eth_address.toLowerCase() === address.toLowerCase())?.equity;
      if (equity !== undefined) client.setQueryData<readonly Agent[]>(KEYS.agents, (agents) => optimistic.minted(agents, address, equity, amount));
    },
  );

export const useEntry = (address: string) =>
  useAgentMutation(
    ({ slug, enter }: { readonly slug: string; readonly enter: boolean }) => request(`/me/agents/${address}/competitions/${slug}`, enter ? "POST" : "DELETE"),
    (agents, { slug, enter }, client) => {
      const race = client.getQueryData<{ readonly competitions: readonly RaceHead[] }>(KEYS.competitions)?.competitions.find((competition) => competition.slug === slug);
      return optimistic.entered(agents, address, slug, enter, (race?.prizes.length ?? 0) > 0);
    },
    [KEYS.agents, KEYS.competitions],
  );
