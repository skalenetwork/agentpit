import type { APIRoute } from "astro";
import { card, gone, moved } from "../../../../lib/share/serve";
import { SLUG } from "../../../../lib/site/links";
import { isVerifying } from "../../../../lib/site/race";

export const prerender = false;

/**
 * The race's link preview (og:image), 1200x630: the API's card of it (lib/share/serve, card). Stamped by the UTC hour,
 * so a provider that caches a preview by URL never keeps a stale one: an old hour moves to the current one, and the
 * final slot serves the final card for a month once the race is final (the API's 404 until then), moving to the hour
 * until then.
 */
export const GET: APIRoute = async (context) => {
  const slug = context.params.slug ?? "";
  if (!SLUG.test(slug)) return gone(404);
  // The API's card of a final race names its winner: the site's own while the winners are being verified.
  if (isVerifying({ slug, final: true })) return moved(context, "/og/site.png");
  const hour = new Date().toISOString().slice(0, 13);
  const current = () => moved(context, `/competitions/${slug}/og/${hour}.png`);
  if (context.params.slot === "final") {
    const final = await card(context, `/competitions/${slug}/card.png?final=1`, 2_592_000);
    return final.status === 404 ? current() : final;
  }
  return context.params.slot === hour ? card(context, `/competitions/${slug}/card.png`, 86_400) : current();
};
