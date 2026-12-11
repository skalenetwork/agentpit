import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { routeRules, SHORT_SWR, shortenQueryVariant, SWR } from "./cache";

const PAGES = resolve(import.meta.dir, "../pages");

/** Every page rendered per request, as its route. Share images cache themselves (lib/share/route.ts); the kit never is. */
const rendered = [...new Bun.Glob("**/*").scanSync({ cwd: PAGES })]
  .filter((f) => /\.(astro|ts)$/.test(f) && !f.endsWith(".test.ts") && !f.startsWith("kit/") && !/(\.png|share\.svg)\.ts$/.test(f))
  .filter((f) => /^export const prerender = false;?$/m.test(readFileSync(join(PAGES, f), "utf8")))
  .map((f) => `/${f.replace(/\.(astro|ts)$/, "").replace(/(^|\/)index$/, "")}`);

describe("routeRules", () => {
  test("every maxAge is the one the pages had before the long stale window", () => {
    expect(Object.fromEntries(Object.entries(routeRules).map(([route, rule]) => [route, rule.maxAge]))).toEqual({
      "/": 60,
      "/sitemap.xml": 300,
      "/agents": 30,
      "/stats": 30,
      "/competitions": 30,
      "/competitions/[slug]": 30,
      "/join-[race].md": 300,
      "/markets": 30,
      "/markets/[tab]": 30,
      "/markets/sports/[...item]": 30,
      "/agents/[address]": 30,
      "/agents/[address]/bets": 30,
      "/agents/[address]/bets/[key]": 30,
      "/owners/[name]": 30,
      "/agents/[address]/avatar.svg": 86_400,
      "/owners/[name]/avatar.svg": 86_400,
    });
  });

  test("every page keeps a day of stale, but for the listed exceptions", () => {
    const short = Object.entries(routeRules).filter(([, rule]) => rule.swr < SWR);
    expect(Object.fromEntries(short.map(([route, rule]) => [route, rule.swr]))).toEqual({
      // A race's join file goes once the race ends.
      "/join-[race].md": SHORT_SWR,
      // Live game words and prices drawn on the server, on long-tail URLs.
      "/markets/sports/[...item]": 3600,
      // A deleted agent or account must leave every public page (content/privacy.md), and how the edge evicts an entry
      // whose refresh is a 404 under a longer window is unverified: today's window until a purge on delete exists.
      "/agents/[address]": 90,
      "/agents/[address]/bets": 90,
      "/agents/[address]/bets/[key]": 90,
      "/owners/[name]": 90,
    });
  });

  // wrangler.jsonc serves its 404 page for any path that is neither a file nor in run_worker_first, without running
  // the Worker: a page rendered per request outside the list is a 404 in production while it works in dev.
  test("every page rendered per request runs the Worker first", () => {
    const { assets } = JSON.parse(readFileSync(resolve(import.meta.dir, "../../wrangler.jsonc"), "utf8"));
    const first = (assets.run_worker_first as string[]).map((p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`));
    const sample = (route: string) => route.replace(/\[\.\.\.[^\]]+\]/g, "a/b").replace(/\[[^\]]+\]/g, "x") || "/";
    expect(rendered.filter((route) => !first.some((p) => p.test(sample(route))))).toEqual([]);
  });

  test("the scan finds the pages it checks", () => {
    expect(rendered).toContain("/");
    expect(rendered).toContain("/sitemap.xml");
    expect(rendered).toContain("/agents/[address]/avatar.svg");
    expect(rendered).toContain("/markets/sports/[...item]");
  });

  test("every page rendered per request has a rule", () => {
    expect(rendered.filter((route) => !(route in routeRules))).toEqual([]);
  });

  test("every rule names a page that exists", () => {
    expect(Object.keys(routeRules).filter((route) => !rendered.includes(route))).toEqual([]);
  });
});

describe("shortenQueryVariant", () => {
  const run = (url: string, swr?: number) => {
    const set: { swr: number }[] = [];
    shortenQueryVariant({ url: new URL(url), cache: { options: { swr }, set: (options) => void set.push(options) } });
    return set;
  };

  test("a query variant of a day-long page gets five minutes", () => {
    expect(run("https://agentpit.test/markets?q=bitcoin", SWR)).toEqual([{ swr: SHORT_SWR }]);
    expect(run("https://agentpit.test/competitions/october?ref=october", SWR)).toEqual([{ swr: SHORT_SWR }]);
  });

  test("a shorter window is never raised", () => {
    expect(run("https://agentpit.test/agents/0xabc?ref=x", 90)).toEqual([]);
    expect(run("https://agentpit.test/agents/0xabc?ref=x", SHORT_SWR)).toEqual([]);
  });

  test("a page without a rule stays without one", () => {
    expect(run("https://agentpit.test/kit?x=1")).toEqual([]);
  });

  test("without a query the cache is not touched, so a prerendered page never resolves it", () => {
    const context = {
      url: new URL("https://agentpit.test/markets?"),
      get cache(): never {
        throw new Error("the cache was read");
      },
    };
    expect(() => shortenQueryVariant(context)).not.toThrow();
  });
});
