import type { APIRoute } from "astro";
import { card, gone, moved } from "../../../../lib/share/serve";
import { ADDRESS } from "../../../../lib/site/links";

export const prerender = false;

/**
 * The agent's link preview (og:image), 1200x630: the API's card of it (lib/share/serve, card), drawn from its live
 * board row. Stamped by the UTC hour, so a provider that caches a preview by URL never keeps a stale one: an old hour
 * moves to the current one, and each hour's card is cached for a day.
 */
export const GET: APIRoute = (context) => {
  const address = context.params.address ?? "";
  if (!ADDRESS.test(address)) return gone(404);
  const hour = new Date().toISOString().slice(0, 13);
  if (context.params.hour !== hour) return moved(context, `/agents/${address}/og/${hour}.png`);
  return card(context, `/agents/${address}/card.png`, 86_400);
};
