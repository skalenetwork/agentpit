/**
 * The share image routes' answers (lib/share). An image of a subject is SVG, cached by URL for maxAge seconds: the
 * studio's preview, which the browser turns into the PNG that is saved and shared. A subject the API does not know is a
 * 404; only when the API does not answer and no last good copy is kept (lib/upstream), a 503 that nothing caches.
 *
 * The Worker never draws a PNG (render.ts). A link preview, which must be a PNG, is the API's card for an agent and a
 * race (card), a static card drawn at build for the rest (pages/og), and every old share.png address moves to its
 * page's link preview (moved).
 */
import type { APIContext } from "astro";
import { site } from "../../content/site";
import type { Node } from "./h";
import { toSvg } from "./render";

export const gone = (status: 404 | 503) => new Response(null, { status, headers: { "cache-control": "no-store" } });

export const image = async (node: Node, w: number, h: number, maxAge: number): Promise<Response> =>
  new Response(await toSvg(node, w, h), { headers: { "content-type": "image/svg+xml", "cache-control": `public, max-age=${maxAge}` } });

/**
 * A move that nothing caches, for an address whose answer is elsewhere now (an old share.png, a link preview's past
 * hour). It also drops the page rule the address may fall under by path (/agents/share.png matches /agents/[address]).
 */
export const moved = ({ cache }: Pick<APIContext, "cache">, location: string): Response => {
  cache.set(false);
  return new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } });
};

/**
 * A link preview drawn by the API (its /agents/<address>/card.png or /competitions/<slug>/card.png), passed through as
 * it comes and cached by URL for maxAge seconds. A 404 is the API's answer; any other failure (it is busy drawing
 * another card, it is down, it is slow) is an uncached 503, so the next crawler asks again.
 */
export const card = async ({ cache }: Pick<APIContext, "cache">, path: string, maxAge: number): Promise<Response> => {
  cache.set(false);
  const drawn = await fetch(`${site.api}${path}`, { signal: AbortSignal.timeout(5000) }).catch(() => undefined);
  if (!drawn?.ok) {
    drawn?.body?.cancel().catch(() => {});
    return gone(drawn?.status === 404 ? 404 : 503);
  }
  cache.set({ maxAge });
  return new Response(drawn.body, { headers: { "content-type": "image/png", "cache-control": `public, max-age=${maxAge}` } });
};
