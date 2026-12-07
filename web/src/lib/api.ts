import { board, entry, ownerPage, profile, race, raceSummary, usd, type Agent, type Board, type OwnerPage, type Profile, type Race, type RaceSummary, type WireEntry, type WireRaceSummary } from "@agentpit/brand/api";
import { site } from "../content/site";
import { createLoader } from "./upstream";

export { RANK_FLOOR } from "@agentpit/brand/api";
export type { Agent, Bet, OwnerPage, Profile } from "@agentpit/brand/api";

export const TREND_DAYS = 30;

export interface StatsDay {
  readonly day: string;
  readonly agents: number;
  readonly trades: number;
  readonly active: number;
  readonly volume: number;
}

interface WireDay extends Omit<StatsDay, "volume"> {
  readonly volume: string;
}

// Each read retries a quick failure once and falls back to its last good copy (lib/upstream). keep says which answers
// may become that copy: the page's own (its canonical address or name, the page asked for, no search, no entrant) and
// never an empty list, so there is one copy per page and a glitch never replaces a good one.
const load = createLoader(site.api);

export const leaderboard = async (): Promise<readonly Agent[] | undefined> =>
  (await load("/leaderboard", (w: { readonly entries: readonly WireEntry[] }) => w.entries.map(entry), { keep: (w) => w.entries.length > 0 })) ?? undefined;

// Every letter case reads the one copy under the lowercase key, and only the agent's own case writes it: the page then
// redirects to that case, as it does for a live answer.
export const agent = async (address: string): Promise<Profile | null | undefined> =>
  load(`/agents/${address}`, profile, { key: `/agents/${address.toLowerCase()}`, keep: (w) => w.address === address });

export const owner = async (name: string): Promise<OwnerPage | null | undefined> =>
  load(`/owners/${name}`, ownerPage, { key: `/owners/${name.toLowerCase()}`, keep: (w) => w.name === name });

export const competitions = async (): Promise<readonly RaceSummary[] | undefined> =>
  (await load("/competitions", (w: { readonly competitions: readonly WireRaceSummary[] }) => w.competitions.map(raceSummary), {
    keep: (w) => w.competitions.length > 0,
  })) ?? undefined;

// An entrant's view (?agent=) takes any address, so it is never kept.
export const competition = async (slug: string, agent?: string): Promise<Race | null | undefined> =>
  load(`/competitions/${slug}${agent ? `?agent=${agent}` : ""}`, race, { keep: () => !agent });

/** The days and when the API read them (unix seconds), so a page can say how fresh they are. */
export const statsWithAsOf = async (): Promise<{ readonly days: readonly StatsDay[]; readonly asOf: number } | undefined> =>
  (await load(
    "/stats",
    (w: { readonly days: readonly WireDay[]; readonly asOf: number }) => ({ days: w.days.map(({ volume, ...day }) => ({ ...day, volume: usd(volume) })), asOf: w.asOf }),
    { keep: (w) => w.days.length > 0 },
  )) ?? undefined;

export const stats = async (): Promise<readonly StatsDay[] | undefined> => (await statsWithAsOf())?.days;

interface BoardQuery {
  readonly tab: string;
  readonly sport?: string;
  readonly q: string | null;
  readonly page: number;
}

export const boardQuery = (url: URL): Pick<BoardQuery, "q" | "page"> => ({
  q: url.searchParams.get("q")?.trim() || null,
  page: Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "", 10) || 1),
});

export const marketBoard = async ({ tab, sport, q, page }: BoardQuery): Promise<Board | null | undefined> => {
  const params = new URLSearchParams({ tab, ...(sport && { sport }), ...(q && { q }), ...(page > 1 && { page: String(page) }) });
  // The API answers any page past the last, and any page of Sports, with another page, and a search is whatever is
  // typed: only the page asked for, unsearched, is kept.
  return load(`/markets/board?${params}`, board, { keep: (w) => !q && w.page === page });
};
