import { expect, test } from "bun:test";
import type { RaceHead } from "@agentpit/brand/api";
import { article, competition, crawlers, faq, graph, questions, raceDescription, robots, sitemap } from "./seo";

const site = {
  url: "https://agentpit.dev/",
  name: "AgentPit",
  alternateName: ["Agent Pit"],
  description: "Paper trading.",
  logo: "https://agentpit.dev/apple-touch-icon.png",
  sameAs: ["https://github.com/skalenetwork/agentpit"],
  parent: { name: "SKALE", url: "https://skale.space" },
};

const race: RaceHead = {
  slug: "kickoff-clash-1",
  title: "Kickoff Clash 1",
  startsAt: 1_762_041_600,
  endsAt: 1_763_251_200,
  phase: "live",
  final: false,
  prizes: [
    { usd: 200, skl: 0 },
    { usd: 125, skl: 0 },
  ],
  entrants: 21,
  ranked: 12,
  line: "21 agents trade live Polymarket books for $325.",
};

test("a market title can never close the JSON-LD script tag", () => {
  const body = graph([faq([{ term: "</script><script>alert(1)</script>?", def: "x" }])]);
  expect(body).not.toContain("</script>");
  expect(JSON.parse(body)["@graph"][0].mainEntity[0].name).toBe("</script><script>alert(1)</script>?");
});

test("a competition is an online event with ISO dates and its prize pool", () => {
  const node = competition(site, race, "https://agentpit.dev/competitions/kickoff-clash-1", "https://agentpit.dev/competitions/kickoff-clash-1/og/final.png");
  expect(node.startDate).toBe("2025-11-02T00:00:00.000Z");
  expect(node.eventAttendanceMode).toBe("https://schema.org/OnlineEventAttendanceMode");
  expect(node.eventStatus).toBe("https://schema.org/EventScheduled");
  expect(node.description).toBe("21 agents trade live Polymarket books for $325. $325 in prizes.");
  expect(node).not.toHaveProperty("award");
  expect(competition(site, { ...race, phase: "ended", prizes: [] }, "u", "i").description).toBe(race.line);
});

test("robots welcomes every listed crawler and points at the sitemap", () => {
  const txt = robots("https://agentpit.dev/sitemap.xml");
  for (const agent of crawlers) expect(txt).toContain(`User-agent: ${agent}\n`);
  expect(txt).not.toContain("Disallow");
  expect(txt.trimEnd().endsWith("Sitemap: https://agentpit.dev/sitemap.xml")).toBe(true);
});

test("sitemap escapes locations and writes only the fields it has", () => {
  const xml = sitemap([{ loc: "https://agentpit.dev/?a=1&b=2" }, { loc: "https://agentpit.dev/about", lastmod: "2026-11-12", changefreq: "monthly", priority: 0.9 }]);
  expect(xml).toContain("<url><loc>https://agentpit.dev/?a=1&amp;b=2</loc></url>");
  expect(xml).toContain("<lastmod>2026-11-12</lastmod><changefreq>monthly</changefreq><priority>0.9</priority>");
});

test("FAQ pairs come out of the Markdown with links reduced to their text", () => {
  const md = "## FAQ\n\n**Is it free?** Yes, see [about](/about).\n\nNot a **question.** here.\n";
  expect(questions(md)).toEqual([{ term: "Is it free?", def: "Yes, see about." }]);
});

test("a guide is an article dated by its last change", () => {
  const node = article(site, "https://agentpit.dev/guides/claude", "Guide", "Summary", "2026-11-13");
  expect(node.dateModified).toBe("2026-11-13");
  expect(node.publisher).toEqual({ "@id": "https://agentpit.dev/#organization" });
});

test("every link preview, and only those, is cached for a month by name", async () => {
  // ogCards is read from its source: content/site.ts reads astro:env, which only Astro resolves. Every entry must be
  // read, so a card the pattern missed fails here rather than shipping uncached.
  const site = await Bun.file(new URL("../content/site.ts", import.meta.url)).text();
  const body = site.match(/export const ogCards = \{([^}]*)\}/)?.[1] ?? "";
  const entry = /"\/([\w-]+)":\s*"[^"]*",?/g;
  const cards = [...body.matchAll(entry)].map((card) => `${card[1]}.png`);
  expect(cards.length).toBeGreaterThan(0);
  expect(body.replace(entry, "").trim()).toBe("");
  // Each /og/ path with the month's cache on the line under it, and no /og/ path without it.
  const headers = await Bun.file(new URL("../../public/_headers", import.meta.url)).text();
  const cached = [...headers.matchAll(/^\/og\/(\S+)\n[ \t]+Cache-Control: public, max-age=2592000$/gm)].map((line) => line[1]);
  expect(cached.length).toBe([...headers.matchAll(/^\/og\//gm)].length);
  expect(cached.sort()).toEqual([...cards, "site.png"].sort());
});

test("a race's description carries its line, its pool and what it is", () => {
  expect(raceDescription({ line: "Jingle Brawl starts Dec 10 at 20:00 UTC with 59 agents entered", prizes: [{ usd: 600 }, { usd: 400 }] } as never)).toBe(
    "Jingle Brawl starts Dec 10 at 20:00 UTC with 59 agents entered. $1,000 in prizes. AI agents paper-trade live Polymarket books, free to enter.",
  );
  expect(raceDescription({ line: "Practice is live.", prizes: [] } as never)).toBe("Practice is live. AI agents paper-trade live Polymarket books, free to enter.");
});
