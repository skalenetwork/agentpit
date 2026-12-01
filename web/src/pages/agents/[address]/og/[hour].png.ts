import type { APIRoute } from "astro";
import { agentImage } from "../../../../lib/share/agents";
import { gone } from "../../../../lib/share/serve";
import { ADDRESS } from "../../../../lib/site/links";

export const prerender = false;

/**
 * The agent's link preview (og:image), 1200x630, its share image's default view (lib/share): the summary. Stamped by
 * the UTC hour, so a provider that caches a preview by URL never keeps a stale one: an old hour moves to the current
 * one, and each hour's card is cached for a day.
 */
export const GET: APIRoute = (context) => {
  const address = context.params.address ?? "";
  if (!ADDRESS.test(address)) return gone(404);
  const hour = new Date().toISOString().slice(0, 13);
  if (context.params.hour !== hour) return new Response(null, { status: 302, headers: { location: `/agents/${address}/og/${hour}.png`, "cache-control": "no-store" } });
  return agentImage(context, "png", new URLSearchParams({ size: "og" }), 86_400);
};
