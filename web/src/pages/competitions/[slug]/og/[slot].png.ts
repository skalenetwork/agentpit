import type { APIRoute } from "astro";
import { raceImage } from "../../../../lib/share/races";
import { SLUG } from "../../../../lib/site/links";

export const prerender = false;

/**
 * The race's link preview (og:image), 1200x630, its share image's default view (lib/share). Stamped by the UTC hour, so
 * a provider that caches a preview by URL never keeps a stale one: an old hour moves to the current one, and the final
 * slot serves the final card for a month once there is one, moving to the hour until then.
 */
export const GET: APIRoute = (context) => {
  const slug = context.params.slug ?? "";
  if (!SLUG.test(slug)) return new Response(null, { status: 404 });
  const hour = new Date().toISOString().slice(0, 13);
  const current = () => new Response(null, { status: 302, headers: { location: `/competitions/${slug}/og/${hour}.png`, "cache-control": "no-store" } });
  const final = context.params.slot === "final";
  if (!final && context.params.slot !== hour) return current();
  return raceImage(context, "png", new URLSearchParams({ size: "og" }), final ? current : undefined);
};
