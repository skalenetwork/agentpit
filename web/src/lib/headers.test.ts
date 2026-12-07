import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { edge, HSTS } from "./headers";

/** public/_headers as its rules: a path line, then its indented header lines. Comments and blank lines skipped. */
const rules = readFileSync(resolve(import.meta.dir, "../../public/_headers"), "utf8")
  .split("\n")
  .reduce<{ path: string; lines: string[] }[]>((out, raw) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return out;
    if (/^\s/.test(raw)) out.at(-1)?.lines.push(line);
    else out.push({ path: line, lines: [] });
    return out;
  }, []);

/** Whether a rule's path matches, the way the adapter reads it (`*` any run, `:name` one segment). */
const matches = (path: string, url: string) => {
  const pattern = path
    .replace(/^https?:\/\/[^/]+/, "")
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/:[A-Za-z]\w*/g, "[^/]+");
  return new RegExp(`^${pattern}$`).test(url);
};

describe("edge", () => {
  test("adds the no-store default and HSTS, keeping the rest", () => {
    const response = edge(new Response("x", { headers: { "x-a": "1" } }));
    expect(response.headers.get("cloudflare-cdn-cache-control")).toBe("no-store");
    expect(response.headers.get("strict-transport-security")).toBe(HSTS);
    expect(response.headers.get("x-a")).toBe("1");
  });

  test("HSTS is two years and leaves subdomains alone, since other hosts share the cache", () => {
    expect(HSTS).toBe("max-age=63072000");
    expect(HSTS).not.toContain("includeSubDomains");
  });
});

describe("public/_headers", () => {
  test("every static asset gets the Worker's HSTS", () => {
    expect(rules.find((r) => r.path === "/*")?.lines).toContain(`Strict-Transport-Security: ${HSTS}`);
  });

  test("no rule over /_astro/* sets Cache-Control, so the adapter keeps its year-long immutable rule", () => {
    // The adapter drops that rule when one matching this probe sets or detaches Cache-Control.
    const over = rules.filter((r) => matches(r.path, "/_astro/probe"));
    expect(over.length).toBeGreaterThan(0);
    expect(over.flatMap((r) => r.lines.filter((l) => /^(!\s*)?cache-control\b/i.test(l)))).toEqual([]);
  });

  test("the matcher reads paths as the adapter does", () => {
    expect(matches("/_astro/*", "/_astro/probe")).toBe(true);
    expect(matches("/:dir/*", "/_astro/probe")).toBe(true);
    expect(matches("/skill.md", "/_astro/probe")).toBe(false);
    expect(matches("/fonts/*", "/_astro/probe")).toBe(false);
  });
});
