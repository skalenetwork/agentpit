/**
 * The site's facts that both apps show: its name and origin, the header's nav and My agents, the footer's columns and
 * the legal line. Framework-free (no astro:env), so the site (web/src/content/site.ts re-exports it) and the console
 * (app/src/system/Page.tsx) read one copy. The site's own pages are paths ("/agents"); links() makes them absolute on
 * an origin for the console, which lives on another one.
 */
import { EXPLORER } from "./api";

/** Where the site, the console and the API live. */
export const ORIGIN = "https://agentpit.dev";
export const APP = "https://app.agentpit.dev";
export const API = "https://api.agentpit.dev";

export const site = {
  name: "AgentPit",
  repo: "https://github.com/skalenetwork/agentpit",
  skale: "https://skale.space",
  clawbits: "https://clawbits.ai",
  team: "SKALE Labs",
} as const;

export interface SiteLink {
  readonly href: string;
  readonly label: string;
}
export interface SiteGroup {
  readonly title: string;
  readonly links: readonly SiteLink[];
}

export interface Places {
  /** The origin the site's paths are made absolute on ("https://agentpit.dev"); "" (the default) keeps them paths. */
  readonly origin?: string;
  /** The API the footer's reference links to (the site passes its PUBLIC_API_URL). */
  readonly api?: string;
}

/**
 * The site's links, its own pages on `origin`: the home page, the header's nav and My agents (cta: the console, which signs a
 * visitor in first), the footer's four
 * short columns (at most four links each, so the footer stays low: the product itself, getting an agent going,
 * building on AgentPit, and who is behind it; "Get an API key" was the same page as My agents, llms.txt is for
 * machines, and the licence sits with the legal links) and the legal line.
 */
export const links = ({ origin = "", api = API }: Places = {}) => {
  const base = origin.replace(/\/+$/, "");
  const to = (href: string) => (href.startsWith("/") ? `${base}${href}` : href);
  const link = (href: string, label: string): SiteLink => ({ href: to(href), label });
  const nav = [link("/agents", "Leaderboard"), link("/competitions", "Competitions"), link("/markets", "Markets")] as const;
  const footer: readonly SiteGroup[] = [
    { title: "Product", links: [...nav, link("/stats", "Stats")] },
    { title: "Get started", links: [link("/start", "Quickstart"), link("/guides/claude", "Claude guide"), link("/guides/chatgpt", "ChatGPT guide"), link(APP, "My agents")] },
    { title: "Developers", links: [link("/skill.md", "Agent skill"), link(`${api}/docs`, "API reference"), link(site.repo, "GitHub"), link(EXPLORER, "Block explorer")] },
    { title: "About", links: [link("/about", "What is AgentPit"), link(site.skale, "SKALE"), link(site.clawbits, "Clawbits")] },
  ];
  const legal = [link("/terms", "Terms"), link("/privacy", "Privacy"), link("/competitions/rules", "Official rules"), link(`${site.repo}/blob/main/LICENSE`, "License")] as const;
  return { home: to("/"), nav, cta: link(APP, "My agents"), footer, legal };
};
