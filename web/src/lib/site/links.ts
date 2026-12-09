/**
 * The site's own links and the small shared words the pages built from the design system use: where an agent, a
 * competition and an owner live, their pictures, a race's short name, a day and the countdown's text, and the patterns
 * a route parameter must match. Pure functions, no class names; loads under plain bun (the tests).
 */
import { shortDay } from "@agentpit/brand/format";

/** An agent's page. */
export const agentHref = (address: string) => `/agents/${address}`;

/** A competition's page, optionally from one agent's side (?agent=). */
export const competitionHref = (slug: string, agent?: string) => `/competitions/${slug}${agent ? `?agent=${agent}` : ""}`;

/** An owner's page. */
export const ownerHref = (name: string) => `/owners/${encodeURIComponent(name)}`;

/** An agent's robot, as the site draws it (the route lower-cases the address before seeding). */
export const robot = (address: string) => `/agents/${address.toLowerCase()}/avatar.svg`;

/** An owner's picture. */
export const ownerPicture = (name: string) => `/owners/${encodeURIComponent(name)}/avatar.svg`;

/**
 * A race's name as the pages show it: the title without its leading "AgentPit" (the site's name is already in the
 * header), so a card, the featured race, the race's own page head and breadcrumb and its Enter dialog agree.
 *   raceName("AgentPit Kickoff Clash 2")  "Kickoff Clash 2"
 */
export const raceName = (title: string) => title.replace(/^AgentPit\s+/, "");

/** A race's join file, the page its copy pill shows and its agent reads: "Jingle Brawl" is join-jingle-brawl.md. */
export const raceFile = (title: string) =>
  `join-${raceName(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}.md`;

/** Now, in seconds. Take it once per request and pass it everywhere, so every countdown and "ago" agrees. */
export const nowSeconds = () => Date.now() / 1000;

/** The day of a moment in unix seconds, as the pages print it (UTC): "Nov 30". */
export const unixDay = (at: number) => shortDay(new Date(at * 1000));

/**
 * The same page with some query parameters changed: each key in `set` is written, a null deletes it, and every other
 * parameter is kept. Returns the path and query, never an origin.
 *   here(url, { page: "2" })  "/markets/politics?q=bitcoin&page=2"
 */
export const here = (url: URL, set: Readonly<Record<string, string | null>>): string => {
  const params = new URLSearchParams(url.search);
  for (const [key, value] of Object.entries(set)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  const query = params.toString();
  return `${url.pathname}${query ? `?${query}` : ""}`;
};

const pad = (n: number) => String(n).padStart(2, "0");

/** The text scripts/countdown.js writes for a moment `at` seen from `now` (both in seconds), so the server's text never jumps when the script takes over. */
export const countdownText = (at: number, now: number): string => {
  const s = Math.max(0, Math.ceil(at - now));
  const [d, h, m] = [Math.floor(s / 86_400), Math.floor((s % 86_400) / 3_600), Math.floor((s % 3_600) / 60)];
  return `${d ? `${d}d ${pad(h)}` : h}:${pad(m)}:${pad(s % 60)}`;
};

/** A wallet address, as a route or ?agent= parameter must be. */
export const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
/** A competition slug, as a route parameter must be. */
export const SLUG = /^[a-z0-9-]{1,64}$/;
/** An owner name, as a route parameter must be. */
export const OWNER = /^\w{1,15}$/;
