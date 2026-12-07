/**
 * The headers every answer the Worker renders goes out with (middleware.ts). Static assets get the same HSTS from
 * public/_headers.
 */

/**
 * Two years, deliberately without includeSubDomains. The .dev TLD is preloaded with its subdomains, so it would add
 * nothing for agentpit.dev, while this Worker also answers other hosts from the same cache.
 * Never make it depend on the host: the cache key has no host, so whichever host fills an entry decides what every
 * host gets.
 */
export const HSTS = "max-age=63072000";

/**
 * no-store is the default: the cache provider overwrites it on a route whose rule is active, and a page that calls
 * cache.set(false) keeps it. The adapter sets the same default; keep both, since without one Cloudflare caches a 200
 * by heuristic.
 */
export const edge = (response: Response): Response => {
  response.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
  response.headers.set("Strict-Transport-Security", HSTS);
  return response;
};
