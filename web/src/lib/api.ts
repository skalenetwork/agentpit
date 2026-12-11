import {
  bet,
  betPage,
  board,
  entry,
  ownerPage,
  profile,
  race,
  raceSummary,
  usd,
  type Agent,
  type Bet,
  type BetPage,
  type BetStatus,
  type Board,
  type OwnerPage,
  type Profile,
  type Race,
  type RaceSummary,
  type WireEntry,
  type WireRaceSummary,
} from "@agentpit/brand/api";
import { site } from "../content/site";
import { createLoader } from "./upstream";

export { RANK_FLOOR } from "@agentpit/brand/api";
export type { Agent, Bet, BetPage, OwnerPage, Profile } from "@agentpit/brand/api";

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
// may become that copy: the page's own (the page asked for, no search, no entrant) and never an empty list, so there
// is one copy per page and a glitch never replaces a good one.
const load = createLoader(site.api);

export const leaderboard = async (): Promise<readonly Agent[] | undefined> =>
  (await load("/leaderboard", (w: { readonly entries: readonly WireEntry[] }) => w.entries.map(entry), { keep: (w) => w.entries.length > 0 })) ?? undefined;

// An agent's and an owner's page keep no copy: a deleted account must leave every public page, and a copy outlives the
// deletion in every data centre that holds one. The edge keeps these pages briefly for the same reason (lib/cache).
const never = { keep: () => false } as const;

/**
 * The agent's profile. With `perStatus`, a trimmed one: at most that many bets of each status (in the page's order), the
 * bets its latest activity and its best and worst bet name, none with fills or prices. An API without trimming sends
 * the whole profile, which the page cuts the same way.
 */
export const agent = async (address: string, perStatus?: number): Promise<Profile | null | undefined> =>
  load(`/agents/${address}${perStatus ? `?bets=${perStatus}` : ""}`, profile, never);

/** A page of one status's bets, without fills or prices; null for an unknown agent, or an API without the route. */
export const agentBets = async (address: string, status: BetStatus, offset: number, limit: number): Promise<BetPage | null | undefined> =>
  load(`/agents/${address}/bets?${new URLSearchParams({ status, offset: String(offset), limit: String(limit) })}`, betPage, never);

/** One bet whole, with its fills and prices; null for a bet the profile does not list, or an API without the route. */
export const agentBet = async (address: string, id: string): Promise<Bet | null | undefined> =>
  load(`/agents/${address}/bets/${encodeURIComponent(id)}`, bet, never);

export const owner = async (name: string): Promise<OwnerPage | null | undefined> => load(`/owners/${name}`, ownerPage, never);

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
