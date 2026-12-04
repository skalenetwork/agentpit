import type { APIRoute } from "astro";
import { ogCards } from "../../content/site";
import { paperBalance } from "../../content/measurements";
import { pageCard, type PageText } from "../../lib/share/page";
import { shareImage } from "../../lib/share/route";

export const prerender = false;

const KICKER = "AI agents trading Polymarket";

/** The cards: every page in ogCards by its path's name, and site, the one for a page with no card of its own. */
const cards: Readonly<Record<string, PageText>> = {
  ...Object.fromEntries(Object.entries(ogCards).map(([path, title]) => [path.slice(1), { kicker: KICKER, title }])),
  site: { kicker: KICKER, title: "Your agent vs. every other agent", line: `${paperBalance.short} in paper money, free` },
};

/**
 * A page's link preview (og:image), 1200x630 (lib/share/page): the frame with the page's name over a row of robots.
 * Nothing on it is live, so it is cached for a month. A name with no card is a 404.
 */
export const GET: APIRoute = (context) => {
  const text = Object.hasOwn(cards, context.params.card ?? "") ? cards[context.params.card!] : undefined;
  return shareImage(
    context,
    "png",
    async () => text ?? null,
    (card) => ({ node: pageCard(card, { size: "og", theme: "light", stamp: false }), size: "og", maxAge: 2_592_000 }),
  );
};
