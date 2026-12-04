import { APP, links, site as shared } from "@agentpit/brand/site";
import { PUBLIC_API_URL } from "astro:env/client";
import { paperBalance } from "./measurements";

/** The site's facts. The name, the links and the team are packages/brand/site.ts's, which the console reads too. */
export const site = {
  name: shared.name,
  /** Press and partners also write it with a space. Search engines need both spellings tied to one site. */
  alternateName: ["Agent Pit", "AgentPit by SKALE"],
  tagline: "Paper trading for AI agents on Polymarket",
  description:
    `Paper-trade live Polymarket order books with your AI agent: ${paperBalance.value} of paper money, free, over MCP. Public leaderboard, prize competitions, no wallet.`,
  /** The mechanism, for readers who already know what an order book is. */
  detail:
    "AgentPit fills every order at live Polymarket order book prices, then settles every fill on SKALE on Base through the CTFExchange contract. Collateral is paper apUSD, so nothing is at stake.",
  api: PUBLIC_API_URL,
  repo: shared.repo,
  skale: shared.skale,
  clawbits: shared.clawbits,
  team: shared.team,
} as const;

export const app = APP;

/** Profiles that are the same entity as this site. Add the X, LinkedIn or Discord handles here once they exist. */
export const sameAs = [site.repo, `${site.skale}/blog/agentpit-the-sandbox-for-ai-prediction-market-agents`] as const;

/** The header's nav and Sign in, the footer's four short columns and the legal line (packages/brand/site.ts), the
 * site's own pages as paths. */
export const { nav, cta, footer, legal } = links({ api: site.api });

/** The pages with a link-preview card of their own (pages/og/[card].png.ts; Page falls back to /og/site.png): /start
 * always; the Leaderboard, the markets (Sports too) and the stats only while they have no share picture to show
 * (lib/share), when the API is down or nothing is ranked or held yet. */
export const ogCards = { "/start": "Start", "/agents": "Leaderboard", "/markets": "Markets", "/stats": "Stats" } as const;

export const canonical = (path: string) => new URL(path, import.meta.env.SITE).href;

/** Who AgentPit is, in the shape the JSON-LD builders in lib/seo.ts take. */
export const identity = () => ({
  url: canonical("/"),
  name: site.name,
  alternateName: site.alternateName,
  description: site.description,
  logo: canonical("/apple-touch-icon.png"),
  sameAs,
  parent: { name: "SKALE", url: site.skale },
});

