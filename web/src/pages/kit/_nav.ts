/**
 * The kit's table of contents: every /kit page in reading order, grouped as the sidebar shows them, plus the colour
 * scheme each kit link carries. Not a route (the leading underscore), and never read by Tailwind or the class gate, so
 * no class names belong here.
 *
 * Each topic is a real route at pages/kit/<slug>/index.astro (the Overview is pages/kit/index.astro), with its own
 * @source line in web/src/styles/system.css. Add a page in all three places: Shell throws on a slug missing here, and
 * the class gate fails on a kit file without its @source line.
 */

export type Scheme = "auto" | "light" | "dark";

export const groups = ["Overview", "Foundations", "Components", "Patterns", "Pages", "Brand", "For agents"] as const;
export type Group = (typeof groups)[number];

export interface Topic {
  slug: string;
  path: string;
  title: string;
  /** One sentence, shown under the title and as the page's description. The Overview reads its own from DESIGN.md. */
  summary: string;
  group: Group;
}

const kit = (slug: string, title: string, group: Group, summary: string): Topic => ({ slug, path: `/kit/${slug}`, title, summary, group });

/** Every page, in the order the sidebar lists them and Previous / Next walks them. */
export const topics: readonly Topic[] = [
  { slug: "overview", path: "/kit", title: "AgentPit design system", summary: "", group: "Overview" },
  kit("colour", "Colour", "Foundations", "Every colour role, light and dark, and the primitives they mix from."),
  kit("contrast", "Contrast", "Foundations", "Every text pair the system promises, computed from theme.css."),
  kit("type", "Type", "Foundations", "Every type role in two Allo faces; one class sets size, line height, tracking and weight."),
  kit("allo", "Allo", "Foundations", "The Allo features the system turns on: ligatures, figures, symbols and rounding."),
  kit("spacing", "Spacing", "Foundations", "The steps on a 4px base, the control heights, the columns and the breakpoints."),
  kit("radii", "Radii", "Foundations", "The radii and the pill; a nested surface's radius is its parent's minus the padding."),
  kit("materials", "Materials", "Foundations", "Glass for the header, raised for the chip, overlay for what floats, the tint for what sits on paper, and the hairlines that divide."),
  kit("motion", "Motion", "Foundations", "The durations, the curves and the one spring."),
  kit("button", "Button", "Components", "Every action and every control-shaped link, always a pill."),
  kit("badge", "Badge", "Components", "A short status, outcome or rank beside content, always with a word."),
  kit("icon-tile", "Icon tile", "Components", "A glyph on a tinted tile, its colour naming a category or a kind of event."),
  kit("card", "Card", "Components", "Groups related content on paper, with one anatomy for figures."),
  kit("row", "Row", "Components", "One line of a list with a single value."),
  kit("meter", "Meter", "Components", "Progress, steps, or a whole split into coloured parts with a legend."),
  kit("input", "Input", "Components", "Text entry, values to copy and one-time codes, always labelled."),
  kit("sheet", "Sheet", "Components", "Everything that floats: dialogs, menus and tooltips."),
  kit("tabs", "Tabs", "Components", "Switches between views of one page, as pills."),
  kit("podium", "Podium", "Components", "The top of a ranking as seats: three or five places, in three sizes."),
  kit("join", "Join dialog", "Components", "A race's way in: what is at stake, then the prompt to send your agent."),
  kit("avatar", "Avatar", "Components", "Every picture of a thing, in the 26% tile or a circle."),
  kit("chip", "Chip", "Components", "A word that rotates, links or copies, only inside a Sentence."),
  kit("sentence", "Sentence", "Components", "The big voice of a screen, one idea per line."),
  kit("page", "Page", "Components", "The document: scheme, fonts, the curtain, the docking header and the footer."),
  kit("page-head", "Page head", "Components", "The head of every data page: breadcrumb, title, meta line, actions."),
  kit("tables", "Tables and prose", "Patterns", "Tabular data is a plain table; long-form text uses prose."),
  kit("app", "App screen", "Patterns", "One data page built only from the system, a reference screen for the interface layer."),
  kit("charts", "Charts", "Patterns", "The chart rules and parts: series colours, the fading area, references, the live dot, daily bars, the race."),
  kit("dashboard", "Dashboard parts", "Patterns", "One card grid, stat cards with tiles, figure lists, the activity feed, the time left, movers, the choice list and the site parts."),
  kit("markets", "Market cards", "Patterns", "A market and a game as cards, their shared foot, and the bar of views and menus over them."),
  kit("tickets", "Tickets", "Patterns", "One agent's position on one outcome of a market, on one side, as a ticket: the market, the side, what went in and the money it made."),
  kit("share", "Sharing", "Patterns", "A page as a picture: the views, sizes and themes, and the studio that makes them."),
  kit("brand", "Brand kit", "Brand", "The logo, app tiles, stickers, the handwritten note and the sky."),
  kit("voice", "Voice and copy", "Brand", "How AgentPit writes: plain words, short lines, honest stakes."),
  kit("rules", "Rules", "For agents", "DESIGN.md as written: rules, Need X use Y, the vocabulary and the checks."),
];

/**
 * Sidebar links that leave the docs layout: full pages of their own, outside Previous / Next.
 */
export const elsewhere: readonly { title: string; path: string; group: Group }[] = [
  { title: "The site", path: "/", group: "Brand" },
];

/** The topic for a slug. Throws for a slug this file does not list. */
export function topic(slug: string): Topic {
  const found = topics.find((t) => t.slug === slug);
  if (!found) throw new Error(`kit: no topic "${slug}" in _nav.ts`);
  return found;
}

/** The scheme a kit URL asks for with ?scheme=; anything else is auto (the OS decides). */
export function scheme(url: URL): Scheme {
  const asked = url.searchParams.get("scheme");
  return asked === "light" || asked === "dark" ? asked : "auto";
}

/** A kit path that keeps the scheme: "/kit/button#sizes" in dark is "/kit/button?scheme=dark#sizes". */
export function link(path: string, to: Scheme): string {
  if (to === "auto") return path;
  const hash = path.indexOf("#");
  const [bare, anchor] = hash < 0 ? [path, ""] : [path.slice(0, hash), path.slice(hash)];
  return `${bare}${bare.includes("?") ? "&" : "?"}scheme=${to}${anchor}`;
}

/** The pages before and after a slug in reading order. */
export function neighbours(slug: string): { prev?: Topic; next?: Topic } {
  const at = topics.findIndex((t) => t.slug === slug);
  if (at < 0) throw new Error(`kit: no topic "${slug}" in _nav.ts`);
  return { prev: topics[at - 1], next: topics[at + 1] };
}
