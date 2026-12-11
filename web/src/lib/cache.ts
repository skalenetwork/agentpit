/**
 * How long Cloudflare may serve the landing's server-rendered pages from its cache (astro.config.ts, routeRules).
 *
 * Astro caches nothing itself: the Cloudflare cache provider only writes `Cloudflare-CDN-Cache-Control: public,
 * max-age, stale-while-revalidate` and a `Cache-Tag: astro-path:<pathname>`. The adapter turns on the Workers Cache,
 * which sits in front of the Worker. Its key is the path, the query, the entrypoint and the Worker version, without the
 * host. Within maxAge an entry is served as it is. Past it, and within swr, Cloudflare serves the stale copy at once
 * and refreshes it in the background, collapsing concurrent misses. Every deploy and every preview starts with an empty
 * cache (the version is in the key), so a day-old page never points at /_astro files a newer deploy removed.
 *
 * Rules match by pathname, so /agents/share.*, /markets/share.* and /competitions/share.* fall under the page rules
 * beside them; lib/share/route.ts drops those.
 */
import type { AstroUserConfig } from "astro";

/** A day of stale: a page stays up from the edge while the API is slow or briefly down. */
export const SWR = 86_400;
/** Five minutes of stale, for what goes out of date with a race's phase and for query variants. */
export const SHORT_SWR = 300;

export const routeRules = {
  "/": { maxAge: 60, swr: SWR },
  "/sitemap.xml": { maxAge: 300, swr: SWR },
  "/agents": { maxAge: 30, swr: SWR },
  "/stats": { maxAge: 30, swr: SWR },
  "/competitions": { maxAge: 30, swr: SWR },
  "/competitions/[slug]": { maxAge: 30, swr: SWR },
  // A race's join file changes only with its race file, and goes once the race ends: the short window.
  "/join-[race].md": { maxAge: 300, swr: SHORT_SWR },
  "/markets": { maxAge: 30, swr: SWR },
  "/markets/[tab]": { maxAge: 30, swr: SWR },
  // Live game words and prices are drawn on the server, on long-tail URLs. The rule also covers /markets/sports.
  "/markets/sports/[...item]": { maxAge: 30, swr: 3600 },
  // A deleted agent or account must leave every public page (content/privacy.md), and how the edge evicts an entry
  // whose refresh is a 404 under a longer window is unverified. Raise these once a purge on delete exists.
  "/agents/[address]": { maxAge: 30, swr: 90 },
  "/agents/[address]/bets": { maxAge: 30, swr: 90 },
  "/agents/[address]/bets/[key]": { maxAge: 30, swr: 90 },
  "/owners/[name]": { maxAge: 30, swr: 90 },
  "/agents/[address]/avatar.svg": { maxAge: 86_400, swr: 604_800 },
  "/owners/[name]/avatar.svg": { maxAge: 86_400, swr: 604_800 },
} satisfies NonNullable<AstroUserConfig["routeRules"]>;

/** The part of a request's Astro.cache that shortenQueryVariant reads and sets. */
interface RequestCache {
  readonly options: { readonly swr?: number };
  set(options: { swr: number }): void;
}

/**
 * A query variant (?ref=, ?agent=, ?q=, ?page=, utm_*) is its own cache entry and is rarely asked for twice, so a day
 * of stale would show whatever an earlier click rendered. Its window drops to SHORT_SWR, never rises (the agent and
 * owner pages keep 90). Call it before the page renders: set() re-enables a cache, and the page's own set(false) on a
 * 404 or 503 must come last. The cache is read only when there is a query, so a prerendered page never resolves it.
 */
export const shortenQueryVariant = (context: { readonly url: URL; readonly cache: RequestCache }): void => {
  if (!context.url.search) return;
  const { cache } = context;
  if ((cache.options.swr ?? 0) > SHORT_SWR) cache.set({ swr: SHORT_SWR });
};
