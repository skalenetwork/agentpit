import { expect, test } from "bun:test";

// The Worker draws no PNG (render.ts): on the Workers Free plan a request has 10 ms of CPU, resvg takes 0.3 to 1.5 s,
// and past the limit Cloudflare stops the isolate with every page it is serving. resvg stays in png.ts, and png.ts in
// what is drawn at build.
test("resvg is imported by png.ts alone, and png.ts only by the cards drawn at build", async () => {
  const root = new URL("../../", import.meta.url).pathname;
  const importers = { resvg: [] as string[], png: [] as string[] };
  for await (const file of new Bun.Glob("**/*.{ts,astro,js}").scan(root)) {
    if (file.endsWith(".test.ts")) continue;
    const text = await Bun.file(root + file).text();
    if (/from\s+["']@resvg\//.test(text)) importers.resvg.push(file);
    if (/from\s+["'][./]*(?:lib\/)?share\/png["']|from\s+["']\.\/png["']/.test(text)) importers.png.push(file);
  }
  expect(importers).toEqual({ resvg: ["lib/share/png.ts"], png: ["pages/og/[card].png.ts"] });
  const card = await Bun.file(`${root}pages/og/[card].png.ts`).text();
  expect(card).toMatch(/export const prerender = true;/);
});
