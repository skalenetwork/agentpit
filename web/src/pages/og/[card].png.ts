import type { APIRoute, GetStaticPaths } from "astro";
import { ogCards } from "../../content/site";
import { paperBalance } from "../../content/measurements";
import { sizes } from "../../lib/share/formats";
import { pageCard, type PageText } from "../../lib/share/page";
import { toPng } from "../../lib/share/render";

/** Drawn once, at build: nothing on a card is live, so the Worker never renders one (wrangler.jsonc leaves /og/ out). */
export const prerender = true;

const KICKER = "AI agents trading Polymarket";

/** The cards: every page in ogCards by its path's name, and site, the one for a page with no card of its own. */
const cards: Readonly<Record<string, PageText>> = {
  ...Object.fromEntries(Object.entries(ogCards).map(([path, title]) => [path.slice(1), { kicker: KICKER, title }])),
  site: { kicker: KICKER, title: "Your agent vs. every other agent", line: `${paperBalance.short} in paper money, free` },
};

export const getStaticPaths = (() => Object.keys(cards).map((card) => ({ params: { card } }))) satisfies GetStaticPaths;

/**
 * A page's link preview (og:image), 1200x630 (lib/share/page): the frame with the page's name over a row of robots, a
 * static file (public/_headers caches it for a month). A name with no card is the site's 404.
 */
export const GET: APIRoute = async ({ params }) => {
  const card = cards[params.card!]!;
  const png = await toPng(pageCard(card, { size: "og", theme: "light", stamp: false }), sizes.og.w, sizes.og.h);
  return new Response(png as Uint8Array<ArrayBuffer>, { headers: { "content-type": "image/png" } });
};
