import type { APIRoute } from "astro";
import { gone, moved } from "../../../lib/share/serve";
import { SLUG } from "../../../lib/site/links";

export const prerender = false;

/** The race's share image as PNG, an address old link previews still hold: the Worker draws no PNG (lib/share/render), so it moves to the race's link preview. */
export const GET: APIRoute = (context) => {
  const slug = context.params.slug ?? "";
  return SLUG.test(slug) ? moved(context, `/competitions/${slug}/og/${new Date().toISOString().slice(0, 13)}.png`) : gone(404);
};
