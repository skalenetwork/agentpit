/**
 * The page scripts as the pages carry them: each file in src/scripts, minified. The CSP's hash of a script and the
 * copy a page inlines both come from `minified`, so the two always agree (astro.config.ts: its `hash` list, and the
 * build plugin that serves `scripts/<file>.js?raw` imports). The files keep their comments; the pages never do.
 */
import { transformSync } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/** The browsers the site supports: the scripts are never minified into syntax they lack, nor the CSS built for older. */
export const browsers = ["chrome123", "edge123", "firefox120", "safari17.5"];

const dir = new URL("../scripts/", import.meta.url);
// By the file's text, so the dev server never serves a stale copy once a script changes.
const cache = new Map<string, string>();

/** The page copy of src/scripts/<name>: its text minified, without comments. */
export function minified(name: string): string {
  const source = readFileSync(new URL(name, dir), "utf8");
  let code = cache.get(source);
  if (code === undefined) {
    code = transformSync(source, { loader: "js", minify: true, target: browsers, legalComments: "none", sourcefile: name }).code.trimEnd();
    cache.set(source, code);
  }
  return code;
}

/** The CSP source for src/scripts/<name>: the hash of the copy the pages inline. */
export const hash = (name: string) => `sha256-${createHash("sha256").update(minified(name)).digest("base64")}` as const;
