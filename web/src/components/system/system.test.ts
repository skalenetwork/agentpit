/**
 * The class gate and the literal guard for the design system. It loads web/src/styles/system.css through Tailwind
 * itself, then checks every class, style block and script in the files that system.css's @source lines name (the
 * components, the site parts, the live pages built from the system and the /kit pages) against the closed vocabulary
 * in packages/brand/system/theme.css and the variants and
 * built-ins listed in DESIGN.md. It also checks that every class DESIGN.md shows compiles.
 *
 * Every failure prints "<file>:<line> <what> -> <fix>", with fixes from renames.ts, and lists every error at once.
 * Run it in the dev image (see DESIGN.md, Checks).
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { PRIMARY_HOVER, SKY_MUTED } from "@agentpit/brand/system/contrast.ts";
import { parseTheme, token } from "@agentpit/brand/system/tokens.ts";
import { fixFor, renames } from "./renames";

const HERE = import.meta.dir;
const SRC = resolve(HERE, "../..");
const WEB = resolve(SRC, "..");
const BRAND = resolve(WEB, "../packages/brand/system");
const ENTRY = join(SRC, "styles/system.css");
const RULES = "packages/brand/system/DESIGN.md";
/** The shared component sheets and their recipes (packages/brand/system/components), which the site and the console both load. */
const SHARED = resolve(WEB, "../packages/brand/system/components");
const SHEETS_INDEX = resolve(SHARED, "../components.css");

// ---------------------------------------------------------------------------------------------------------------------
// Tailwind, loaded the way @tailwindcss/vite loads system.css.

interface Variant {
  kind: "static" | "functional" | "compound" | "arbitrary";
  root?: string;
  value?: { kind: "named" | "arbitrary"; value: string } | null;
  modifier?: unknown;
  variant?: Variant;
}
interface Candidate {
  kind: "static" | "functional" | "arbitrary";
  root?: string;
  value?: { kind: "named" | "arbitrary"; value: string; fraction?: string | null } | null;
  modifier?: { kind: "named" | "arbitrary"; value: string } | null;
  variants: Variant[];
  important: boolean;
}
interface DesignSystem {
  candidatesToCss(classes: string[]): (string | null)[];
  parseCandidate(raw: string): Candidate[];
}

const twEntry = Bun.resolveSync("tailwindcss", WEB);
const twDir = dirname(dirname(twEntry));
const tw = (await import(twEntry)) as { __unstable__loadDesignSystem(css: string, options: object): Promise<DesignSystem> };
const loadStylesheet = async (id: string, base: string) => {
  const path = id === "tailwindcss" ? join(twDir, "index.css") : id.startsWith(".") ? resolve(base, id) : Bun.resolveSync(id, base);
  return { path, base: dirname(path), content: readFileSync(path, "utf8") };
};
const ds = await tw.__unstable__loadDesignSystem(readFileSync(ENTRY, "utf8"), { base: dirname(ENTRY), loadStylesheet });
const theme = parseTheme(readFileSync(join(BRAND, "theme.css"), "utf8"));

const cssCache = new Map<string, string | null>();
const css = (cls: string) => {
  if (!cssCache.has(cls)) cssCache.set(cls, ds.candidatesToCss([cls])[0] ?? null);
  return cssCache.get(cls) ?? null;
};

// ---------------------------------------------------------------------------------------------------------------------
// The vocabulary.

/** Class names that compile to nothing on purpose: Tailwind's group and peer markers, and the hooks the hashed scripts
 * (chips.js, reveal.js) and Art.astro look for. Components style their own parts through data-* attributes instead. */
const HOOKS = new Set(["group", "peer", "token", "sizer", "layer", "text", "chips", "sentence", "line", "phrase", "cut"]);

/** The custom utilities theme.css defines (roles, materials, link, prose, tilts). */
const UTILITIES = new Set(theme.utilities.map((u) => u.name).filter((name) => !name.includes("*")));

/** A class backed by a theme token: its CSS reads one of the closed namespaces. */
const TOKEN = /var\(--(?:color|spacing|height|container|radius|font-weight|tilt)-[\w-]+\)|var\(--font-mono\)/;

/** DESIGN.md's list of the allowed variants and token-free built-in utilities ("Variants and built-ins"), so the
 * list agents read is the list the gate enforces. Words expand {a,b} and {1..9} the way a shell does. */
function expand(word: string): string[] {
  const m = /\{([^{}]*)\}/.exec(word);
  if (!m) return [word];
  const range = /^(\d+)\.\.(\d+)$/.exec(m[1] ?? "");
  const parts = range ? Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, i) => String(Number(range[1]) + i)) : (m[1] ?? "").split(",");
  return parts.flatMap((part) => expand(word.slice(0, m.index) + part + word.slice(m.index + m[0].length)));
}
const DESIGN = readFileSync(resolve(WEB, "..", RULES), "utf8");
const ALLOWED: Record<string, Set<string>> = {};
{
  const block = /<!-- builtins:start -->([\s\S]*?)<!-- builtins:end -->/.exec(DESIGN)?.[1];
  if (!block) throw new Error(`${RULES} has no <!-- builtins:start --> … <!-- builtins:end --> block`);
  let kind = "";
  for (const line of block.split("\n")) {
    if (!line.trim() || line.startsWith("`")) continue;
    const words = line.trim().split(/\s+/);
    if (!/^\s/.test(line)) kind = words.shift() ?? "";
    for (const word of words) for (const name of expand(word)) (ALLOWED[kind] ??= new Set()).add(name);
  }
}
/** Named variants only. Compounds (group-, peer-) of these are fine too, and not-open. */
const VARIANTS = ALLOWED.variant ?? new Set<string>();
/** Built-in utilities that need no token: layout, alignment, numerals, the default transitions. */
const BUILT_INS = ALLOWED["built-in"] ?? new Set<string>();
const LISTS = `${RULES}, Vocabulary`;

/** Classes only some files may write, and why. */
const SCOPED: { pattern: RegExp; files: string[]; fix: string }[] = [
  { pattern: /^-?z-10$/, files: ["Page.astro"], fix: "only Page stacks (z-10 header, -z-10 sky); menus and dialogs use the top layer" },
  { pattern: /^opacity-10$/, files: ["Page.astro"], fix: "only Page's watermark is faded; use opacity-0 or opacity-100" },
  { pattern: /^scheme-only-light$/, files: ["Page.astro", "Badge.astro", "index.astro"], fix: "only a medal Badge (and the kit's light panels) pins the scheme" },
  { pattern: /^scheme-(?:only-dark|dark|light|light-dark|normal)$/, files: ["index.astro"], fix: "only the kit's dark preview panels set a scheme" },
  { pattern: /^bg-(?:gold|silver|bronze)$/, files: ["Badge.astro"], fix: "<Badge rank={1|2|3}>: medal colour is always a function of rank" },
  { pattern: /^(?:text|fill|stroke|border)-(?:gold|silver|bronze)$/, files: ["Badge.astro", "Podium.astro"], fix: "medal colour lives in Badge and the Podiums (D13)" },
  { pattern: /^glass$/, files: ["Page.astro", "index.astro"], fix: "glass is the header capsule, which Page draws" },
  { pattern: /^raised$/, files: ["Chip.astro", "CopyPrompt.astro", "index.astro"], fix: "raised is the chip pill: use a Chip (or CopyPrompt, the hero's copy chip); content is flat" },
  { pattern: /^overlay$/, files: ["Sheet.astro", "index.astro"], fix: "overlay is what floats: use a Sheet (dialog, menu or tooltip)" },
  { pattern: /^text-hero$/, files: ["Sentence.astro", "index.astro"], fix: '<Sentence as="h1">, once per page; headings take text-display or text-title' },
  { pattern: /^text-quiet$/, files: ["Button.astro", "Input.astro", "index.astro"], fix: "quiet is for disabled labels only, which Button and Input set; faded or secondary text is text-muted" },
];

const ROLES = ["text-hero", "text-display", "text-title", "text-lead", "text-body", "text-small", "text-label", "text-fine"];

/** The scripts astro.config.ts hashes for the CSP. A system file may inline only these. */
const HASHED = [...readFileSync(join(WEB, "astro.config.ts"), "utf8").matchAll(/hash\("([\w.-]+)"\)/g)].map((m) => m[1] ?? "");

// ---------------------------------------------------------------------------------------------------------------------
// Reading files.

const lineAt = (text: string, at: number) => text.slice(0, at).split("\n").length;
/** Blanks text[start, end) but keeps its newlines, so offsets and line numbers still hold. */
const blank = (text: string, start: number, end: number) => text.slice(0, start) + text.slice(start, end).replace(/[^\n]/g, " ") + text.slice(end);

/** The string literals in a piece of JavaScript, with their offsets; comments are skipped. A template literal's ${…}
 * expressions are read too, so `flex ${on ? "gap-2" : "gap-3"}` yields "gap-2" and "gap-3" as well. */
function literals(code: string, offset = 0): { value: string; at: number }[] {
  const out: { value: string; at: number }[] = [];
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === "/" && code[i + 1] === "/") {
      const end = code.indexOf("\n", i);
      if (end < 0) break;
      i = end;
    } else if (c === "/" && code[i + 1] === "*") {
      const end = code.indexOf("*/", i + 2);
      if (end < 0) break;
      i = end + 1;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      let value = "";
      while (j < code.length && code[j] !== c) {
        if (code[j] === "\\") {
          value += code[j + 1] ?? "";
          j += 2;
        } else if (c === "`" && code[j] === "$" && code[j + 1] === "{") {
          let depth = 1;
          j += 2;
          const from = j;
          while (j < code.length && depth) {
            if (code[j] === "{") depth++;
            else if (code[j] === "}") depth--;
            j++;
          }
          out.push(...literals(code.slice(from, j - 1), offset + from));
          value += " ";
        } else value += code[j++];
      }
      out.push({ value, at: offset + i + 1 });
      i = j;
    }
  }
  return out;
}

/** The text of a balanced {…} expression starting at `open`. */
function expression(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

interface Parsed {
  /** The frontmatter only, everything else blanked. */
  front: string;
  /** The template with frontmatter, comments, <style> and <script> bodies blanked. */
  markup: string;
  styles: { body: string; at: number; attrs: string }[];
  scripts: { attrs: string; body: string; at: number }[];
}

function parse(source: string): Parsed {
  const fence = /^---\r?\n[\s\S]*?\r?\n---/.exec(source);
  const end = fence ? fence[0].length : 0;
  const front = blank(source, end, source.length);
  let markup = blank(source, 0, end);
  const styles: Parsed["styles"] = [];
  const scripts: Parsed["scripts"] = [];
  for (const m of markup.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style\s*>/g)) styles.push({ attrs: m[1] ?? "", body: m[2] ?? "", at: (m.index ?? 0) + m[0].indexOf(">") + 1 });
  for (const m of markup.matchAll(/<script\b([^>]*?)(?:\/>|>([\s\S]*?)<\/script\s*>)/g)) scripts.push({ attrs: m[1] ?? "", body: m[2] ?? "", at: m.index ?? 0 });
  for (const m of [...markup.matchAll(/<(style|script)\b[^>]*>([\s\S]*?)<\/\1\s*>/g)]) {
    const start = (m.index ?? 0) + m[0].indexOf(">") + 1;
    markup = blank(markup, start, start + (m[2] ?? "").length);
  }
  for (const m of [...markup.matchAll(/\{\/\*[\s\S]*?\*\/\}|<!--[\s\S]*?-->/g)]) markup = blank(markup, m.index ?? 0, (m.index ?? 0) + m[0].length);
  return { front, markup, styles, scripts };
}

interface Found {
  cls: string;
  line: number;
  /** "class" when it came from a class attribute, "string" when a frontmatter string was judged to be a class list. */
  from: "class" | "string";
}

/** Tailwind recognises the syntax (even when it compiles to nothing), or it is a hook or a known legacy name. */
const classLike = (token: string) => HOOKS.has(token) || token in renames || /\[/.test(token) || css(token) !== null || (/[-:]/.test(token) && ds.parseCandidate(token).length > 0);

function classes(source: string, p: Parsed = parse(source)): Found[] {
  const out: Found[] = [];
  const add = (text: string, at: number, from: Found["from"]) => {
    for (const m of text.matchAll(/\S+/g)) out.push({ cls: m[0], line: lineAt(source, at + (m.index ?? 0)), from });
  };
  for (const m of p.markup.matchAll(/(?<![\w:-])class=(["'])([\s\S]*?)\1/g)) add(m[2] ?? "", (m.index ?? 0) + m[0].indexOf(m[1] ?? "") + 1, "class");
  for (const m of p.markup.matchAll(/(?<![\w:-])class(?::list)?=\{/g)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    const expr = expression(p.markup, open);
    for (const s of literals(expr, open + 1)) {
      // Comparison operands (Tag === "h1") are values, not classes.
      const before = expr.slice(0, s.at - open - 2).trimEnd();
      const after = expr.slice(s.at - open - 1 + s.value.length + 1).trimStart();
      if (/[!=]==?$/.test(before) || /^[!=]==?/.test(after)) continue;
      add(s.value, s.at, "class");
    }
  }
  // Variant maps live in frontmatter: a string whose words are mostly classes is a class list, and every word counts.
  for (const s of literals(p.front)) {
    const words = s.value.split(/\s+/).filter(Boolean);
    const like = words.filter(classLike).length;
    if (like > 0 && like * 2 > words.length) add(s.value, s.at, "string");
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// The class gate.

function variantProblem(v: Variant): string | null {
  if (v.kind === "arbitrary") return "an arbitrary variant";
  if (v.kind === "static") return v.root === "dark" ? "dark:" : VARIANTS.has(v.root ?? "") ? null : `the ${v.root}: variant (not in ${LISTS})`;
  if (v.kind === "functional") {
    if ((v.root ?? "").startsWith("@")) return "a container variant";
    if (v.value?.kind === "arbitrary") return "an arbitrary variant";
    const name = `${v.root}-${v.value?.value ?? ""}`;
    return VARIANTS.has(name) ? null : `the ${name}: variant (not in ${LISTS})`;
  }
  if (!["group", "peer", "not"].includes(v.root ?? "") || v.modifier || !v.variant) return `the ${v.root}-…: variant`;
  if (v.variant.kind === "arbitrary" || (v.variant.kind === "functional" && v.variant.value?.kind === "arbitrary")) return "an arbitrary variant";
  if (v.root === "not" && v.variant.root !== "open") return "not-…: (only not-open: is in the system)";
  return variantProblem(v.variant);
}

/** The name SCOPED rules match a file by: its basename, except that a live route named index.astro (pages/index.astro,
 * pages/agents/index.astro…) is "route", so only the kit's pages get the index.astro exemptions (glass, raised, overlay,
 * text-hero, scheme-*, text-quiet) that their specimens and dark panels need. A bare "index.astro" is the kit's. */
const scopeName = (file: string) => (/(?:^|\/)pages\/(?!kit\/)(?:[^/]+\/)*index\.astro$/.test(file) ? "route" : basename(file));

/** What is wrong with one class in one file, or null when it is in the system. */
export function classProblem(cls: string, file: string): string | null {
  if (HOOKS.has(cls)) return null;
  const name = scopeName(file);
  const [c] = ds.parseCandidate(cls);
  if (!c) return css(cls) === null ? "not in the system vocabulary" : null;
  if (c.important) return "!important";
  if (c.kind === "arbitrary") return "an arbitrary property";
  if (c.value?.kind === "arbitrary") return "an arbitrary value";
  for (const v of c.variants) {
    const problem = variantProblem(v);
    if (problem) return problem;
  }
  const bare = cls.split(":").at(-1) ?? cls;
  if (c.modifier) {
    const tenths = c.root === "w" && /^w-[1-9]\/10$/.test(bare);
    if (c.value?.fraction && !tenths) return "a fraction (meters take w-1/10 to w-9/10 or w-full; columns take grid-cols-N)";
    if (!tenths) return c.modifier.kind === "arbitrary" ? "an arbitrary modifier" : "a /N modifier (colours come whole: wash, line, muted)";
  }
  if (/^(?:duration|delay|ease)-/.test(bare)) return "a motion class (motion lives in the component's style)";
  if (/^(?:leading|tracking)-/.test(bare)) return "a leading or tracking class (each role carries its own)";
  if (bare === "transition-all") return "transition-all";
  // A component's classes live in its .astro, its recipe (.ts) and its React twin (.tsx): one name, any of the three.
  // "route" and the kit's index.astro match exactly, so a live index page never inherits the kit's exemptions.
  const stem = (f: string) => f.replace(/\.(?:astro|tsx?)$/, "");
  const allowed = (files: string[]) => files.some((f) => f === name || (f !== "index.astro" && name !== "route" && stem(f) === stem(name)));
  for (const rule of SCOPED) if (rule.pattern.test(bare)) return allowed(rule.files) ? null : `${bare} outside ${rule.files.join(" or ")} (${rule.fix})`;
  if (/^-?z-/.test(bare) || /^opacity-/.test(bare) || /^scheme-/.test(bare)) if (!BUILT_INS.has(bare)) return `${bare}`;
  const out = css(cls);
  if (out === null) return "not in the system vocabulary";
  if (/var\(--container-/.test(out) && !/^max-w-/.test(bare)) return "a column key outside max-w- (use max-w-page, -wide, -text or -narrow)";
  if (UTILITIES.has(bare) || TOKEN.test(out) || BUILT_INS.has(bare)) return null;
  return `a built-in utility that is not in ${LISTS}`;
}

const FIX = `see ${RULES} and /kit`;
const report = (file: string, line: number, what: string, fix?: string) => `${file}:${line} ${what} -> ${fix ?? FIX}`;

// ---------------------------------------------------------------------------------------------------------------------
// The literal guard.

type Kind = "colour" | "easing" | "timing" | "font-weight" | "font-size" | "letter-spacing" | "shadow" | "z-index" | "filter" | "opacity" | "length";
const KIND_FIX: Record<Kind, string> = {
  colour: "a colour token: var(--color-…)",
  easing: "var(--ease-out), var(--ease-in-out) or var(--ease-spring)",
  timing: "var(--duration-fast), var(--duration-base) or var(--duration-slow)",
  "font-weight": "a role, font-semibold, or var(--font-weight-…)",
  "font-size": "a role (text-hero … text-label); em is fine for geometry",
  "letter-spacing": "nothing: each role carries its own tracking",
  shadow: "a material: glass, raised or overlay, or var(--raised-cut)",
  "z-index": "nothing: only Page stacks; menus and dialogs use the top layer",
  filter: "var(--raised-cut), or no blur (only glass blurs, in theme.css)",
  opacity: "0 or 1 (an opacity class, opacity-0 or opacity-100); colours come whole: wash, line, muted",
  length: "var(--spacing-N) or var(--height-…), or em and % for geometry that scales with its line",
};

/** CSS named colours (all but transparent and currentColor), which bypass the tokens as surely as a hex does. */
const NAMED = new RegExp(
  `(?<![\\w-])(?:${"aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen".replace(/ /g, "|")})(?![\\w-])`,
  "i",
);
/** Attributes that paint: a named colour there is a colour literal. */
const PAINT = /^(?:fill|stroke|color|stop-color|flood-color|lighting-color)$/;
/** Properties whose px and rem lengths belong to the spacing and height tokens. */
const SIZED = /^(?:padding|margin|gap|row-gap|column-gap|inset|top|right|bottom|left|border-radius|(?:min-|max-)?(?:width|height))(?:-[\w-]+)?$/;
/** The breakpoint values, each with its token, for the media queries in component styles. */
const BREAKPOINTS = new Map(theme.tokens.filter((t) => t.name.startsWith("--breakpoint-")).map((t) => [t.value, t.name] as const));
/** Custom properties a style may read without declaring them: reveal.js sets --t per word; --tilt is registered in theme.css. */
const SET_ELSEWHERE = new Set(["--t", "--tilt", "--font-geist-mono"]);

/** Component constants the guard counts: each file may hold exactly this many literals of each kind. */
const COUNTED: Record<string, Partial<Record<Kind, number>>> = {
  // The primary hover: color-mix(in oklab, var(--color-ink) 88%, var(--color-paper)), equal to contrast.ts PRIMARY_HOVER.
  "Button.css": { colour: 1 },
  // The handwritten note: its draw and write delays (--draw-at, --write-at), Caveat's own +0.01em, and its geometry
  // beside the chip from lg and under it below (the pill's 2px, the note's offsets, the arrow's widths, the words' margins).
  "Chip.astro": { timing: 2, "letter-spacing": 1, length: 8 },
  // The tooltip's hover delay (--wait) and its anchor's lift while it shows.
  "Sheet.css": { timing: 1, "z-index": 1 },
  // The in-chip die-cut ring (0.055em of white).
  "Avatar.css": { shadow: 1 },
  // The grain over the sky, at 16%; and the sticky bar's stacking (data-sticky), over the content and under the header.
  "Page.css": { opacity: 1, "z-index": 1 },
  // The live dot's dip, to 35%.
  "Badge.css": { opacity: 1 },
  // The same live dip, in the chart part's own keyframes (Badge's are badge-pulse, in Badge.css): the end-dot halo.
  "TrendChart.css": { opacity: 1 },
  // The scroll reveal: each word and chip from 20% and blurred by 0.08em, the lead and cue from 20%, to sharp.
  "Sentence.astro": { opacity: 3, filter: 2 },
};

interface Declaration {
  prop: string;
  value: string;
  at: number;
}
interface Rule {
  prelude: string;
  at: number;
  depth: number;
}

/** Declarations and rule preludes in a stylesheet, with offsets; comments are skipped. */
function walk(text: string): { decls: Declaration[]; rules: Rule[]; statements: Rule[] } {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const decls: Declaration[] = [];
  const rules: Rule[] = [];
  const statements: Rule[] = [];
  let depth = 0;
  let start = 0;
  let paren = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "(") paren++;
    else if (c === ")") paren--;
    if (paren > 0) continue;
    if (c === "{" || c === ";" || c === "}") {
      const piece = src.slice(start, i);
      const trimmed = piece.trim();
      const at = start + piece.indexOf(trimmed);
      if (c === "{") rules.push({ prelude: trimmed, at, depth: depth++ });
      else if (trimmed) {
        const colon = trimmed.indexOf(":");
        if (depth === 0) statements.push({ prelude: trimmed, at, depth });
        else if (colon > 0 && /^-{0,2}[a-z][\w-]*$/i.test(trimmed.slice(0, colon).trim()))
          decls.push({ prop: trimmed.slice(0, colon).trim().toLowerCase(), value: trimmed.slice(colon + 1).trim(), at });
      }
      if (c === "}") depth--;
      start = i + 1;
    }
  }
  return { decls, rules, statements };
}

function kindsOf(d: Declaration): Kind[] {
  const out: Kind[] = [];
  const v = d.value;
  const bare = v.replace(/"[^"]*"|'[^']*'|url\([^)]*\)|var\([^)]*\)/g, " ");
  if (/(?<![\w-])#[0-9a-f]{3,8}(?![\w-])|(?<![\w-])(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|light-dark|color-mix|color)\(/i.test(v) || NAMED.test(bare)) out.push("colour");
  if (/(?<![\w-])(?:cubic-bezier|linear|steps)\(|(?<![\w-])(?:ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)(?![\w(-])/.test(v)) out.push("easing");
  for (const _ of v.matchAll(/(?<![\w.-])\d*\.?\d+m?s(?![\w-])/g)) out.push("timing");
  if (d.prop === "font-weight" && /^\d/.test(v)) out.push("font-weight");
  if (d.prop === "font-size" && /\d(?:px|rem)\b/.test(v)) out.push("font-size");
  if (d.prop === "font" && !/^(?:inherit|var\()/.test(v)) out.push("font-size");
  if (d.prop === "letter-spacing" && !/^(?:inherit|normal|var\()/.test(v)) out.push("letter-spacing");
  if (/^(?:-webkit-)?(?:box-shadow|backdrop-filter)$/.test(d.prop) && !/^(?:none|var\(--[\w-]+\))$/.test(v)) out.push("shadow");
  if (/drop-shadow\(/.test(v)) out.push("shadow");
  if (d.prop === "z-index") out.push("z-index");
  if (/(?<![\w-])blur\(/.test(v) && /(?<![\w.-])\d*\.?\d+(?:px|r?em)\b/.test(bare) && !/backdrop-filter$/.test(d.prop)) out.push("filter");
  if (d.prop === "opacity" && !/^(?:0|1|var\(--[\w-]+\))$/.test(v)) out.push("opacity");
  if (SIZED.test(d.prop) && /(?<![\w.-])\d*\.?\d+(?:px|rem)\b/.test(bare)) out.push("length");
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Checking one file.

/** Every problem in one file, as "<file>:<line> <what> -> <fix>". `file` is used for messages and file-scoped rules. */
export function check(file: string, source: string): string[] {
  const errors: string[] = [];
  const name = basename(file);
  const p = parse(source);

  for (const found of classes(source, p)) {
    const problem = classProblem(found.cls, file);
    if (problem) errors.push(report(file, found.line, `${found.cls}: ${problem}`, fixFor(found.cls)));
  }

  // A text role on code-like text sets Allo, so it must also take font-mono (which sorts after the role).
  for (const m of p.markup.matchAll(/<(code|kbd|samp|pre)\b([^>]*)>/g)) {
    const attrs = m[2] ?? "";
    if (ROLES.some((role) => new RegExp(`(?<![\\w-])${role}(?![\\w-])`).test(attrs)) && !/(?<![\w-])font-mono(?![\w-])/.test(attrs))
      errors.push(report(file, lineAt(source, m.index ?? 0), `<${m[1]}> with a text role but no font-mono`, "add font-mono"));
  }

  // Colour literals in markup (an SVG fill, a data attribute) bypass the tokens as surely as a style block does.
  for (const m of p.markup.matchAll(/(?<=\s)([\w:-]+)=(["'])([^"']*)\2/g)) {
    if (/^(?:xlink:)?href$/.test(m[1] ?? "")) continue;
    const value = (m[3] ?? "").replace(/url\(#[^)]*\)/g, "");
    if (/(?<![\w&-])#[0-9a-f]{3,8}(?![\w-])|(?<![\w-])(?:rgba?|hsla?|oklch|oklab|light-dark|color-mix)\(/i.test(value) || (PAINT.test(m[1] ?? "") && NAMED.test(value)))
      errors.push(report(file, lineAt(source, m.index ?? 0), `${m[1]}="${value.slice(0, 40)}" (a colour literal)`, "currentColor with a text-* class, or a token in the component's style"));
  }
  // A system component takes no class: it would be dropped or, worse, restyle the component from outside.
  for (const m of p.markup.matchAll(/<(Button|Badge|Card|Row|Input|Sheet|Avatar|Chip|Sentence|Page|PageHead|Tabs|IconTile|Meter)\b/g)) {
    let depth = 0;
    let quote = "";
    let end = m.index ?? 0;
    for (; end < p.markup.length; end++) {
      const c = p.markup[end];
      if (quote) quote = c === quote ? "" : quote;
      else if (depth === 0 && (c === '"' || c === "'")) quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    const tag = p.markup.slice(m.index ?? 0, end);
    if (/\sclass(?::list)?=/.test(tag.replace(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, " ")))
      errors.push(report(file, lineAt(source, m.index ?? 0), `class on <${m[1]}>`, "never restyle a component from outside: add a variant to it, or wrap it in an element"));
  }
  // Geist Mono has one face and font-synthesis-weight is off, so mono never takes semibold.
  for (const m of p.markup.matchAll(/(?<![\w:-])class(?::list)?=(?:"([^"]*)"|\{)/g)) {
    const text = m[1] ?? literals(expression(p.markup, (m.index ?? 0) + m[0].length - 1)).map((l) => l.value).join(" ");
    if (/(?<![\w-])font-mono(?![\w-])/.test(text) && /(?<![\w-])font-semibold(?![\w-])/.test(text))
      errors.push(report(file, lineAt(source, m.index ?? 0), "font-mono with font-semibold", "drop font-semibold: Geist Mono has one weight"));
    // The tint is the fill and no edge (theme.css, tint): a fill or border-line beside it would fight it for both.
    const fill = /(?<![\w:-])(?:bg-[\w-]+|border-line|hover:bg-wash)(?![\w-])/.exec(text)?.[0];
    if (/(?<![\w:-])tint(?![\w-])/.test(text) && fill)
      errors.push(report(file, lineAt(source, m.index ?? 0), `tint with ${fill}`, "drop it: the tint sets the fill, drops the edge and lays one wash over itself on hover"));
  }
  if (/(?<![\w:-])style=/.test(p.markup))
    errors.push(report(file, lineAt(source, p.markup.search(/(?<![\w:-])style=/)), "a style attribute", "a class, or a data-* hook styled in the component's <style> (the CSP blocks style=)"));
  if (/define:vars/.test(p.markup))
    errors.push(report(file, lineAt(source, p.markup.indexOf("define:vars")), "define:vars", "a data-* attribute and a rule in the component's style (the CSP blocks inline styles)"));

  for (const s of p.scripts) {
    const inline = /\bis:inline\b/.test(s.attrs);
    const html = /set:html=\{(\w+)\}/.exec(s.attrs)?.[1];
    const json = /type="application\/ld\+json"/.test(s.attrs);
    // Cloudflare Web Analytics: the one external script, from the one origin the CSP's script-src allows (Page).
    if (/\bsrc="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js"/.test(s.attrs) && !s.body.trim()) continue;
    const origin = html && new RegExp(`import\\s+${html}\\s+from\\s+["'][^"']*scripts/([\\w.-]+)\\?raw["']`).exec(p.front)?.[1];
    if (json) continue;
    if (!inline || !html || s.body.trim() || !origin || !HASHED.includes(origin))
      errors.push(
        report(
          file,
          lineAt(source, s.at),
          "a script that is not an inline copy of a hashed script",
          `<script is:inline set:html={x} /> with x imported from scripts/<file>.js?raw, where <file> is in astro.config.ts's hash list (${HASHED.join(", ")})`,
        ),
      );
  }

  const counts: Partial<Record<Kind, number>> = {};
  for (const style of p.styles) {
    const { decls, rules, statements } = walk(style.body);
    for (const r of rules.filter((r) => r.depth === 0 && !/^@layer\s+components$/.test(r.prelude)))
      errors.push(report(file, lineAt(source, style.at + r.at), `"${r.prelude.slice(0, 40)}" outside @layer components`, "wrap the component's rules in @layer components { … }"));
    for (const st of statements.filter((st) => !/^@layer\s+[\w\s,]+$/.test(st.prelude)))
      errors.push(report(file, lineAt(source, style.at + st.at), `"${st.prelude.slice(0, 40)}" outside @layer components`, "wrap the component's rules in @layer components { … }"));
    if (!/@layer\s+properties,\s*theme,\s*base,\s*components,\s*utilities;/.test(style.body))
      errors.push(report(file, lineAt(source, style.at), "a <style> without the layer order", 'start it with "@layer properties, theme, base, components, utilities;" so preflight never outranks it'));
    // Every var() names a token, a :root constant, or a custom property this style declares.
    const declared = new Set(decls.filter((d) => d.prop.startsWith("--")).map((d) => d.prop));
    for (const d of decls)
      for (const v of d.value.matchAll(/var\(\s*(--[\w-]+)/g))
        if (!token(theme, v[1] ?? "") && !declared.has(v[1] ?? "") && !SET_ELSEWHERE.has(v[1] ?? ""))
          errors.push(report(file, lineAt(source, style.at + d.at), `var(${v[1]}): not a token`, `a token from packages/brand/system/theme.css (or declare ${v[1]} in this style)`));
    // Breakpoints come from the theme, so a component's media query and the sm: md: lg: classes always agree.
    for (const r of rules.filter((r) => r.prelude.startsWith("@media")))
      for (const v of r.prelude.matchAll(/(\d*\.?\d+)(px|r?em)\b/g))
        if (!BREAKPOINTS.has(v[0]))
          errors.push(report(file, lineAt(source, style.at + r.at), `${r.prelude.slice(0, 40)}: ${v[0]} is not a breakpoint`, [...BREAKPOINTS.entries()].map(([value, t]) => `${value} (${t})`).join(", ")));
    for (const d of decls) {
      for (const kind of kindsOf(d)) {
        counts[kind] = (counts[kind] ?? 0) + 1;
        if (!(COUNTED[name]?.[kind] ?? 0)) errors.push(report(file, lineAt(source, style.at + d.at), `${d.prop}: ${d.value.slice(0, 60)} (${kind} literal)`, KIND_FIX[kind]));
      }
    }
  }
  // The counts hold for the real file (a snippet checked under its name has no style to count).
  if (p.styles.length)
    for (const [kind, n] of Object.entries(COUNTED[name] ?? {}) as [Kind, number][])
      if ((counts[kind] ?? 0) !== n)
        errors.push(report(file, 1, `${counts[kind] ?? 0} counted ${kind} literals, expected ${n}`, `reuse a token; only change COUNTED in system.test.ts for a reviewed component constant`));

  // Frontmatter literals: colours and timings belong in theme.css, not in a component's script.
  for (const s of literals(p.front)) {
    if (/(?<![\w-])#[0-9a-f]{3,8}(?![\w-])|(?<![\w-])(?:rgba?|hsla?|oklch|oklab|light-dark|color-mix)\(|cubic-bezier\(/i.test(s.value))
      errors.push(report(file, lineAt(source, s.at), `"${s.value.slice(0, 40)}" (a colour or easing literal)`, "a token in theme.css"));
  }

  // Page files: one h1 Sentence and one handwritten note at most.
  if (file.includes("pages/")) {
    if ((p.markup.match(/<Sentence\b[^>]*\bas="h1"/g) ?? []).length > 1) errors.push(report(file, 1, 'more than one <Sentence as="h1">', "one h1 Sentence per page; the rest are h2"));
    if ((p.markup.match(/<Chip\b[^>]*\snote=/g) ?? []).length > 1) errors.push(report(file, 1, "more than one Chip note", "one handwritten note per page"));
  }
  return errors;
}

// ---------------------------------------------------------------------------------------------------------------------
// The layout check: one card size and one gap per card grid, and one card stack a section, so consecutive cards are
// always one gap apart (DESIGN.md, Spacing and layout: "One card grid").

/** Every start tag in an .astro template (the frontmatter, style and script bodies skipped), with its literal classes. */
interface Tag {
  name: string;
  line: number;
  classes: string[];
  /** A literal size="card" or size="panel"; a computed one is unknown and never flagged. */
  size?: string;
  /** Index of the enclosing element's tag in the list, or -1 at the top. */
  parent: number;
}
const VOID = new Set(["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
export function tags(source: string): Tag[] {
  const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---/, (front) => front.replace(/[^\n]/g, " "));
  const out: Tag[] = [];
  const stack: { name: string; index: number }[] = [];
  let i = 0;
  while (i < body.length) {
    const open = body.indexOf("<", i);
    if (open < 0) break;
    const closing = body[open + 1] === "/";
    const m = /^[A-Za-z][\w.:-]*/.exec(body.slice(open + (closing ? 2 : 1)));
    const fragment = body[open + (closing ? 2 : 1)] === ">";
    if (!m && !fragment) {
      i = open + 1;
      continue;
    }
    const name = m?.[0] ?? "";
    // The end of the tag: the first > outside quotes and braces.
    let j = open + 1 + (closing ? 1 : 0) + name.length;
    let depth = 0;
    let quote = "";
    for (; j < body.length; j++) {
      const c = body[j];
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    const attrs = body.slice(open + 1 + name.length, j);
    i = j + 1;
    if (closing) {
      const at = stack.map((t) => t.name).lastIndexOf(name);
      if (at >= 0) stack.length = at;
      continue;
    }
    const line = body.slice(0, open).split("\n").length;
    const literal = [...attrs.matchAll(/(?:^|\s)class="([^"]*)"/g)].map((c) => c[1] ?? "");
    const list = /class:list=\{/.exec(attrs);
    if (list) {
      let k = list.index + list[0].length;
      let d = 1;
      const from = k;
      for (; k < attrs.length && d > 0; k++) d += attrs[k] === "{" ? 1 : attrs[k] === "}" ? -1 : 0;
      literal.push(...[...attrs.slice(from, k).matchAll(/"([^"]*)"/g)].map((c) => c[1] ?? ""));
    }
    const size = /(?:^|\s)size="(card|panel)"/.exec(attrs)?.[1];
    out.push({ name, line, classes: literal.join(" ").split(/\s+/).filter(Boolean), size, parent: stack.at(-1)?.index ?? -1 });
    const selfClosing = attrs.trimEnd().endsWith("/") || VOID.has(name);
    if (!selfClosing) {
      stack.push({ name, index: out.length - 1 });
      // Style and script bodies are not markup.
      if (name === "style" || name === "script") {
        const end = body.indexOf(`</${name}>`, i);
        i = end < 0 ? body.length : end;
      }
    }
  }
  return out;
}

/** The gap steps a tag sets (gap-4, sm:gap-x-3), by axis: "x", "y" or both. */
const gapsOf = (classes: readonly string[]) =>
  classes.flatMap((c) => {
    const m = /^(?:[\w-]+:)?gap-(?:(x|y)-)?(\d+)$/.exec(c);
    return m ? [{ axis: m[1] ?? "xy", step: Number(m[2]) }] : [];
  });
/** A card group: a grid with a gap, or a flex box whose gap is a card gap (under 8, the section rhythm). */
const isGroup = (t: Tag) => {
  const gaps = gapsOf(t.classes);
  return gaps.length > 0 && (t.classes.includes("grid") || (t.classes.includes("flex") && gaps.every((g) => g.step < 8)));
};

/** Cards that share a group must share a size, and every group between a card and its outermost group one gap step. */
export function layout(file: string, source: string): string[] {
  const all = tags(source);
  const errors: string[] = [];
  const sizes = new Map<number, Map<string, number>>();
  for (const card of all.filter((t) => t.name === "Card")) {
    const chain: number[] = [];
    for (let p = card.parent; p >= 0; p = all[p]?.parent ?? -1) {
      const t = all[p];
      if (!t) break;
      if (isGroup(t)) chain.push(p);
      else if (gapsOf(t.classes).some((g) => g.step >= 8)) break;
    }
    const steps = new Set(chain.flatMap((p) => gapsOf(all[p]?.classes ?? []).map((g) => g.step)));
    if (steps.size > 1)
      errors.push(`${file}:${card.line} a Card in a card grid with gaps ${[...steps].map((n) => `gap-${n}`).join(" and ")} -> one gap across and down (gap-4), the same in every nested group`);
    const outer = chain.at(-1);
    if (outer !== undefined && card.size) {
      const seen = sizes.get(outer) ?? new Map<string, number>();
      if (!seen.has(card.size)) seen.set(card.size, card.line);
      sizes.set(outer, seen);
    }
  }
  for (const [group, seen] of sizes)
    if (seen.size > 1)
      errors.push(
        `${file}:${all[group]?.line} a card grid holding Card size="card" (line ${seen.get("card")}) and size="panel" (line ${seen.get("panel")}) -> one size per grid: size="card"; a panel is only a lone full-width block`,
      );
  // One stack a section: the cards a section column (gap 8 and up) holds sit in one group, so each card is one gap from
  // the next. Cards split between two blocks of a section column sit the section's gap apart, twice the card gap, and
  // read as a break that is not there. A panel (size="panel") is a lone full-width block by design and never counts.
  const blocks = new Map<number, Map<number, number>>();
  all.forEach((card, index) => {
    if (card.name !== "Card" || card.size === "panel") return;
    let child = index;
    for (let p = card.parent; p >= 0; p = all[p]?.parent ?? -1) {
      const t = all[p];
      if (!t) break;
      if (gapsOf(t.classes).some((g) => g.step >= 8)) {
        const seen = blocks.get(p) ?? new Map<number, number>();
        if (!seen.has(child)) seen.set(child, card.line);
        blocks.set(p, seen);
        break;
      }
      // A fragment draws no box: the block is the element under it.
      if (t.name !== "" && t.name !== "Fragment") child = p;
    }
  });
  // A block that holds its own visible heading (an h2 or h3 that is not sr-only) starts a new section on purpose: the
  // section gap before it is the break its heading names.
  const titled = new Set<number>();
  all.forEach((t) => {
    if (!/^h[23]$/.test(t.name) || t.classes.includes("sr-only")) return;
    for (let p = t.parent; p >= 0; p = all[p]?.parent ?? -1) titled.add(p);
  });
  for (const [section, seen] of blocks) {
    // In page order (a block's index is its place in the markup): every block after the first must open with a heading.
    const plain = [...seen].toSorted(([a], [b]) => a - b).slice(1).filter(([block]) => !titled.has(block));
    if (plain.length > 0)
      errors.push(
        `${file}:${all[section]?.line} Cards in ${seen.size} separate blocks of one section (lines ${[...seen.values()].join(", ")}) -> one card stack: put them in one gap-4 group, so every card sits one gap from the next (a block may stand a section's gap apart only when it opens with its own visible heading)`,
      );
  }
  return errors;
}

/**
 * A shared sheet (packages/brand/system/components/<Name>.css): the same checks as a component's <style>, and, since
 * nothing scopes it, no :global() (invalid outside Astro) and no selector that does not name a data-* hook (a bare
 * element or class selector would restyle every page).
 */
export function checkSheet(file: string, css: string): string[] {
  const errors = check(file, `<style>${css}</style>`);
  if (/:global\(/.test(css)) errors.push(report(file, lineAt(css, css.indexOf(":global(")), ":global() in a shared sheet", "drop it: a shared sheet is global already"));
  const { rules } = walk(css);
  // Keyframe steps (from, to, 50%) are not selectors.
  // Each selector of a list: split at its top-level commas only, never inside :is() or :where().
  const selectors = (prelude: string) => {
    const out: string[] = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i < prelude.length; i++) {
      if (prelude[i] === "(") depth++;
      else if (prelude[i] === ")") depth--;
      else if (prelude[i] === "," && depth === 0) {
        out.push(prelude.slice(from, i));
        from = i + 1;
      }
    }
    return [...out, prelude.slice(from)];
  };
  for (const r of rules.filter((r) => !r.prelude.startsWith("@") && !/^(?:from|to|\d*\.?\d+%)(?:\s*,\s*(?:from|to|\d*\.?\d+%))*$/.test(r.prelude)))
    for (const selector of selectors(r.prelude))
      if (!/\[data-[\w-]+/.test(selector) && !/^\s*(?:html|:root)\b/.test(selector))
        errors.push(report(file, lineAt(css, r.at), `"${selector.trim().slice(0, 40)}" names no data-* hook`, "anchor it on the component's own hook (data-<name>, data-<name>-<part>)"));
  return errors;
}

/** A recipe (packages/brand/system/components/<Name>.ts): every class it hands out is in the system. */
export function checkRecipe(file: string, source: string): string[] {
  const errors: string[] = [];
  for (const s of literals(source))
    for (const token of s.value.split(/\s+/).filter((t) => t && classLike(t))) {
      const problem = classProblem(token, file);
      if (problem) errors.push(report(file, lineAt(source, s.at), `${token}: ${problem}`, fixFor(token)));
    }
  return errors;
}

/**
 * A console file (app/, React): every class it hands out is in the system, and it writes no style prop. The source is
 * transpiled first, so JSX text (with its apostrophes) never confuses the string scan; a class's line is its first
 * place in the source.
 */
const transpiler = new Bun.Transpiler({ loader: "tsx" });
export function checkConsole(file: string, source: string): string[] {
  const errors: string[] = [];
  const style = source.search(/\sstyle=\{/);
  if (style >= 0) errors.push(report(file, lineAt(source, style), "a style prop", "a class, or a data-* hook in a shared sheet (the site's CSP blocks style=)"));
  // A JSX element's name becomes a string ("table"), which Tailwind would read as a utility: drop those first.
  const code = file.endsWith(".html") ? source.replace(/[\s\S]*?class="([^"]*)"/g, '"$1" ') : transpiler.transformSync(source).replace(/\b(?:jsx|jsxs|jsxDEV|createElement)\w*\(\s*"[a-z][\w-]*"/g, "jsx(_");
  for (const s of literals(code))
    for (const token of s.value.split(/\s+/).filter((t) => t && !/["'()=]/.test(t) && classLike(t))) {
      const problem = classProblem(token, file);
      if (problem) errors.push(report(file, lineAt(source, Math.max(0, source.indexOf(token))), `${token}: ${problem}`, fixFor(token)));
    }
  return errors;
}

// ---------------------------------------------------------------------------------------------------------------------
// The files in scope.

const COMPONENTS = readdirSync(HERE)
  .filter((f) => f.endsWith(".astro"))
  .map((f) => join(HERE, f));
/** What system.css's @source lines name, so the gate checks exactly the files Tailwind compiles for the system. */
const SOURCES = [...readFileSync(ENTRY, "utf8").matchAll(/@source\s+"([^"]+)"/g)].map((m) => m[1] ?? "");
const SCOPE = SOURCES.flatMap((source) => {
  const path = resolve(dirname(ENTRY), source);
  const glob = new Bun.Glob(basename(path));
  return existsSync(dirname(path)) ? readdirSync(dirname(path)).filter((f) => glob.match(f)).map((f) => join(dirname(path), f)) : [];
});
const rel = (path: string) => relative(WEB, path);
/** The console's files on the system: its twins and the screens moved so far (each joins as it moves). */
const APP = resolve(WEB, "../app");
const CONSOLE = [
  ...["src/system", "src/site"].flatMap((dir) => readdirSync(join(APP, dir)).filter((f) => f.endsWith(".tsx")).map((f) => join(APP, dir, f))),
  ...["index.html", "src/shell.tsx", "src/pages/agents.tsx", "src/pages/agent.tsx", "src/pages/add.tsx", "src/pages/account.tsx", "src/pages/sign-in.tsx", "src/pages/auth-callback.tsx"].map((f) => join(APP, f)),
];
const SHEETS = readdirSync(SHARED).filter((f) => f.endsWith(".css")).map((f) => join(SHARED, f));
const RECIPES = readdirSync(SHARED).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts")).map((f) => join(SHARED, f));
/** The recipe a component renders from, if it has one. */
const recipeOf = (component: string) => RECIPES.find((r) => basename(r, ".ts") === basename(component, ".astro"));
/** Every kit page and part, found on disk rather than listed, so a new one without an @source line fails the gate.
 * _Md.astro (no classes) stays out on purpose. */
const KIT_FILES = [...new Bun.Glob("pages/kit/**/*.astro").scanSync({ cwd: SRC })].map((f) => join(SRC, f)).filter((f) => !/\/_Md\.astro$/.test(f));

describe("the gate itself", () => {
  test("Tailwind is pinned to 4.3.3, since the gate uses its unstable design-system API", () => {
    const pkg = JSON.parse(readFileSync(join(WEB, "package.json"), "utf8")) as { dependencies: Record<string, string> };
    expect(pkg.dependencies.tailwindcss).toBe("4.3.3");
    expect((JSON.parse(readFileSync(join(twDir, "package.json"), "utf8")) as { version: string }).version).toBe("4.3.3");
  });

  test("system.css turns off automatic detection and reads only .astro files, every component and the kit among them", () => {
    expect(readFileSync(ENTRY, "utf8"), 'keep @import "tailwindcss" source(none): without it Tailwind scans all of web/').toMatch(/@import\s+"tailwindcss"\s+source\(none\);/);
    expect(
      SOURCES.filter((s) => !(s.endsWith(".astro") || s.endsWith("packages/brand/system/components/*.ts")) || /[*?[{]/.test(dirname(s))),
      "an @source line names .astro files or the shared recipes, with a glob in the file name only (renames.ts and the fixtures name banned classes on purpose)",
    ).toEqual([]);
    expect([...COMPONENTS, ...KIT_FILES].filter((f) => !SCOPE.includes(f)).map(rel), "add an @source line for these to styles/system.css").toEqual([]);
  });

  const style = (css: string) => `<style>@layer properties, theme, base, components, utilities; @layer components { ${css} }</style>`;
  const fixtures: [string, string, string][] = [
    ["an arbitrary value", '<div class="p-[7px]"></div>', "p-[7px]"],
    ["a colour modifier", '<div class="text-ink/50"></div>', "text-ink/50"],
    ["dark:", '<div class="dark:bg-wash"></div>', "dark:bg-wash"],
    ["an arbitrary variant", '<div class="has-[a]:bg-wash [&_a]:text-ink min-[480px]:p-4"></div>', "has-[a]:bg-wash"],
    ["a container variant", '<div class="@min-[640px]:p-4 @page:p-4"></div>', "@page:p-4"],
    ["a legacy class, with its fix", '<div class="text-caption rounded-control"></div>', "text-label"],
    ["a Tailwind default, with its fix", '<div class="text-sm bg-white"></div>', "text-small"],
    ["a weight class", '<div class="font-medium"></div>', "delete"],
    ["a motion class", '<div class="duration-150 ease-out delay-100"></div>', "duration-150"],
    ["leading, tracking and transition-all", '<div class="leading-none tracking-tight transition-all"></div>', "transition-all"],
    ["a stray opacity", '<div class="opacity-37"></div>', "opacity-37"],
    ["z-* outside Page", '<div class="z-10"></div>', "z-10"],
    ["a medal outside Badge", '<div class="bg-gold"></div>', "bg-gold"],
    ["!important", '<div class="bg-wash!"></div>', "!important"],
    ["a role on code without font-mono", '<code class="text-small">x</code>', "font-mono"],
    ["a style attribute", '<div style="color: red"></div>', "style attribute"],
    ["define:vars", "<style define:vars={{ a }}>@layer components { a { color: var(--a); } }</style>", "define:vars"],
    ["a colour literal", "<style>@layer properties, theme, base, components, utilities; @layer components { a { color: #fff; } }</style>", "colour literal"],
    ["a timing literal", "<style>@layer properties, theme, base, components, utilities; @layer components { a { transition: color 200ms ease; } }</style>", "timing literal"],
    ["a rule outside @layer components", "<style>@layer properties, theme, base, components, utilities; a { color: var(--color-ink); }</style>", "outside @layer components"],
    ["a style with no layer order", "<style>@layer components { a { color: var(--color-ink); } }</style>", "layer order"],
    ["a processed script", "<script>console.log(1)</script>", "hashed script"],
    ["a colour literal in markup", '<svg fill="#2e5cff"><path data-x="rgb(1 2 3)" /></svg>', 'fill="#2e5cff"'],
    ["a class in a frontmatter variant map", '---\nconst tones = { a: "bg-wash text-sm px-3" };\n---\n<div class:list={[tones.a]}></div>', "text-sm"],
    ["a class:list string", '<div class:list={["flex", ok && "gap-1.5"]}></div>', "gap-1.5"],
    ["a class:list string after a comparison", '<div class:list={[kind === "a" ? "text-sm" : "text-label"]}></div>', "text-sm"],
    ["a class inside a template literal's ${…}", '<div class={`flex ${a ? "gap-1.5" : "gap-2"}`}></div>', "gap-1.5"],
    ["a fraction that is not a tenth", '<div class="w-1/2"></div>', "a fraction"],
    ["a built-in missing from DESIGN.md's list", '<div class="underline"></div>', "not in packages/brand/system/DESIGN.md"],
    ["a variant missing from DESIGN.md's list", '<div class="first:pt-0"></div>', "first: variant"],
    ["glass outside Page", '<div class="glass rounded-card p-5"></div>', "glass outside"],
    ["text-hero outside Sentence", '<h2 class="text-hero">x</h2>', "text-hero outside"],
    ["quiet text outside Button and Input", '<p class="text-label text-quiet">Entries closed</p><input class="placeholder:text-quiet" />', "text-quiet outside"],
    ["a medal text colour outside Badge and Podium", '<svg class="text-gold"><path class="fill-silver" /></svg>', "text-gold outside"],
    ["a class on a system component", '<Card size="card" class="mt-8" />', "class on <Card>"],
    ["font-mono with font-semibold", '<code class="text-small font-mono font-semibold">x</code>', "font-mono with font-semibold"],
    ["the tint beside a fill or an edge", '<div class="rounded-card tint border-line p-4"></div><a class="tint hover:bg-wash"></a>', "tint with border-line"],
    ["a named colour in a style", style("a { color: white; background: navy; }"), "colour literal"],
    ["a named colour in markup", '<svg fill="white"><path stroke="red" /></svg>', 'fill="white"'],
    ["the font shorthand", style("a { font: 600 13px/1 sans-serif; }"), "font-size literal"],
    ["a blur", style("a { filter: blur(4px); }"), "filter literal"],
    ["an opacity literal", style("a { opacity: 0.37; }"), "opacity literal"],
    ["px spacing, radius and gap", style("a { padding: 7px 13px; border-radius: 12px; gap: 6px; }"), "length literal"],
    ["a var() that is not a token", style("a { color: var(--color-faint); }"), "var(--color-faint): not a token"],
    ["a media query off the breakpoints", style("@media (width >= 63rem) { a { color: var(--color-ink); } }"), "63rem is not a breakpoint"],
  ];
  for (const [what, source, needle] of fixtures) {
    test(`catches ${what}`, () => {
      const errors = check("web/src/components/system/Fixture.astro", source);
      expect(
        errors.some((e) => e.includes(needle)),
        errors.join("\n") || "no errors",
      ).toBe(true);
    });
  }

  test("passes clean markup, and allows the file-scoped classes in their own files", () => {
    const clean = '<div class="flex items-center gap-2 bg-wash text-ink transition-colors hover:text-accent current:bg-wash max-sm:hidden w-3/10 group-hover:bg-line"></div>';
    expect(check("web/src/components/system/Fixture.astro", clean)).toEqual([]);
    expect(check("web/src/components/system/Page.astro", '<header class="fixed z-10"><div class="-z-10 opacity-10"></div></header>')).toEqual([]);
    expect(check("web/src/components/system/Badge.astro", '<span class="bg-gold scheme-only-light"></span>')).toEqual([]);
    expect(check("web/src/components/system/Input.astro", '<input class="placeholder:text-muted disabled:placeholder:text-quiet" />')).toEqual([]);
    expect(check("web/src/components/site/Podium.astro", '<span class="text-gold"></span>')).toEqual([]);
  });

  test("a live route named index.astro never inherits the kit's index.astro exemptions", () => {
    for (const route of ["web/src/pages/index.astro", "web/src/pages/agents/index.astro"])
      for (const cls of ["glass", "raised", "overlay", "text-hero", "scheme-dark", "text-quiet"])
        expect(
          check(route, `<div class="${cls}"></div>`).some((e) => e.includes(`${cls} outside`)),
          `${route}: ${cls}`,
        ).toBe(true);
    expect(check("web/src/pages/kit/index.astro", '<div class="glass scheme-dark"></div>')).toEqual([]);
    expect(check("web/src/pages/kit/colour/index.astro", '<div class="scheme-only-dark text-quiet"></div>')).toEqual([]);
  });

  test("a page file holds one h1 Sentence and one note", () => {
    const page = '<Sentence as="h1"></Sentence><Sentence as="h1"></Sentence><Chip note="a" /><Chip note="b" />';
    const errors = check("web/src/pages/kit/index.astro", page);
    expect(errors.some((e) => e.includes("h1"))).toBe(true);
    expect(errors.some((e) => e.includes("note"))).toBe(true);
  });
});

describe("one card grid and one card stack a section (DESIGN.md, Spacing and layout)", () => {
  /** The live pages and the parts they are built from, plus the two kit pages that compose card grids. */
  const GRIDS = /^src\/(?:pages\/(?!kit\/)|pages\/kit\/(?:dashboard|app)\/|components\/site\/)/;
  test("catches a panel in a grid of cards", () => {
    const source = '<div class="grid grid-cols-3 gap-4"><div class="grid lg:col-span-2"><Card size="panel" title="a" /></div><Card size="card" title="b" /></div>';
    expect(layout("Fixture.astro", source).some((e) => e.includes('size="panel"'))).toBe(true);
  });
  test("catches rows of one card group spaced unlike its columns", () => {
    const source = '<div class="flex flex-col gap-6"><div class="grid grid-cols-2 gap-4"><Card size="card" /><Card size="card" /></div></div>';
    expect(layout("Fixture.astro", source).some((e) => e.includes("gap-6 and gap-4") || e.includes("gap-4 and gap-6"))).toBe(true);
    expect(layout("Fixture.astro", '<div class="grid grid-cols-2 gap-x-4 gap-y-8"><Card size="card" /></div>').length).toBe(1);
    expect(layout("Fixture.astro", '<div class="grid grid-cols-2 gap-x-4 gap-y-3"><Card size="card" /></div>').length).toBe(1);
  });
  test("passes one grid, and a lone panel between sections", () => {
    const source = `<div class="flex flex-col gap-8">
  <div class="flex flex-col gap-4"><div class="grid grid-cols-4 gap-4"><Card size="card" /></div><div class="grid grid-cols-3 gap-4"><div class="grid lg:col-span-2"><Card size="card">{a && (<b>x</b>)}</Card></div><Card size={big ? "panel" : "card"} /></div></div>
  <Card size="panel" title="Send your agent in" />
</div>`;
    expect(layout("Fixture.astro", source)).toEqual([]);
  });
  test("catches cards split into two blocks of a section, so they sit the section's gap apart", () => {
    const split = '<div class="flex flex-col gap-8"><div class="flex flex-col gap-4"><Card size="card" /><Card size="card" /></div><section><Card size="card" /></section></div>';
    expect(layout("Fixture.astro", split).some((e) => e.includes("separate blocks"))).toBe(true);
    // A fragment draws no box, so the blocks are the elements under it.
    expect(layout("Fixture.astro", split.replace('<div class="flex flex-col gap-4">', '<><div class="flex flex-col gap-4">').replace("</section></div>", "</section></></div>")).some((e) => e.includes("separate blocks"))).toBe(true);
    // A heading only screen readers hear does not open a section.
    expect(layout("Fixture.astro", split.replace("<section>", '<section><h2 class="sr-only">S</h2>')).some((e) => e.includes("separate blocks"))).toBe(true);
  });
  test("passes a later block that opens with its own heading", () => {
    const titled = '<div class="flex flex-col gap-8"><div class="flex flex-col gap-4"><Card size="card" /></div><section class="flex flex-col gap-4"><h2>Today</h2><Card size="card" /></section></div>';
    expect(layout("Fixture.astro", titled)).toEqual([]);
  });
  test("the live pages, the site parts, /kit/dashboard and /kit/app keep one card size and one gap per card grid", () => {
    const files = SCOPE.filter((f) => GRIDS.test(relative(WEB, f)));
    expect(files.length, "the check reads the pages it names (a path that moved would pass vacuously)").toBeGreaterThan(20);
    const errors = files.flatMap((f) => layout(rel(f), readFileSync(f, "utf8")));
    expect(errors, `\n${errors.join("\n")}\n`).toEqual([]);
  });
});

describe("the system's files", () => {
  test("the components are all here", () => {
    const names = COMPONENTS.map((f) => basename(f, ".astro")).sort();
    expect(names).toEqual(["Avatar", "Badge", "Button", "Card", "Chip", "CopyPrompt", "IconTile", "Input", "Meter", "Page", "PageHead", "Row", "Sentence", "ShareStudio", "Sheet", "Tabs"]);
  });

  test("the extractor reads every component (a blind extractor cannot pass)", () => {
    const count = (f: string) => {
      const recipe = recipeOf(f);
      return classes(readFileSync(f, "utf8")).length + (recipe ? literals(readFileSync(recipe, "utf8")).flatMap((l) => l.value.split(/\s+/).filter(classLike)).length : 0);
    };
    const thin = COMPONENTS.map((f) => [rel(f), count(f)] as const).filter(([, n]) => n < 5);
    expect(thin, "fewer than 5 classes found: the extractor missed this file's class lists").toEqual([]);
  });

  test("every class, style and script is in the system", () => {
    const errors = SCOPE.flatMap((f) => (f.endsWith(".ts") ? checkRecipe(rel(f), readFileSync(f, "utf8")) : check(rel(f), readFileSync(f, "utf8"))));
    expect(errors, `\n${errors.join("\n")}\n`).toEqual([]);
  });

  test("every shared sheet is in the system, global-safe, and imported once by components.css", () => {
    const errors = SHEETS.flatMap((f) => checkSheet(rel(f), readFileSync(f, "utf8")));
    expect(errors, `\n${errors.join("\n")}\n`).toEqual([]);
    const imported = [...readFileSync(SHEETS_INDEX, "utf8").matchAll(/@import\s+"\.\/components\/([^"]+)"/g)].map((m) => m[1]);
    expect(imported.toSorted(), "components.css imports every sheet exactly once").toEqual(SHEETS.map((f) => basename(f)).toSorted());
    expect(readFileSync(ENTRY, "utf8"), "system.css imports the shared sheets").toMatch(/@import\s+"@agentpit\/brand\/system\/components\.css";/);
  });

  test("the console check is not blind: it catches an off-system class and a style prop in TSX", () => {
    const bad = checkConsole("app/src/x.tsx", 'export const X = () => <div className={`p-[7px] ${a ? "text-sm" : "flex"}`} style={{ color: "red" }}>it\'s</div>;');
    expect(bad.map((e) => e.split(" ")[1]).toSorted()).toEqual(["a", "p-[7px]:", "text-sm:"]);
    expect(checkConsole("app/src/x.tsx", 'export const X = () => <table className="flex gap-2 text-label">it\'s</table>;')).toEqual([]);
  });

  test("the console's twins and moved screens use only the system's classes", () => {
    const errors = CONSOLE.flatMap((f) => checkConsole(rel(f), readFileSync(f, "utf8")));
    expect(errors, `\n${errors.join("\n")}\n`).toEqual([]);
  });

  test("a component is styled by its <style> or by its shared sheet, never both", () => {
    const both = COMPONENTS.filter((f) => /<style\b/.test(readFileSync(f, "utf8")) && SHEETS.some((s) => basename(s, ".css") === basename(f, ".astro"))).map(rel);
    expect(both).toEqual([]);
  });

  test("Button's primary hover is contrast.ts's PRIMARY_HOVER, the mix the contrast test checks", () => {
    const button = readFileSync(join(SHARED, "Button.css"), "utf8");
    expect(button.match(/color-mix\([^;]*\)(?=;)/g) ?? []).toEqual([PRIMARY_HOVER]);
  });

  test("a sky page's muted is contrast.ts's SKY_MUTED, the value the curtain pairs check", () => {
    const page = readFileSync(join(SHARED, "Page.css"), "utf8");
    expect(page.match(/--color-muted:\s*[^;]+(?=;)/g) ?? [], "Page sets --color-muted once, on the sky page's root, to SKY_MUTED").toEqual([`--color-muted: ${SKY_MUTED}`]);
    expect(page, "the reassignment is keyed on the sky field").toMatch(/html:has\(\[data-sky\]\)\s*\{\s*--color-muted:/);
  });

  test("no file writes a colour token but Page's sky muted, so the pairs contrast.ts checks are the pairs on screen", () => {
    // A var() passes the colour-literal check, so a page could still repoint a token (--color-muted: var(--color-quiet)).
    const writes = [...SCOPE, ...SHEETS].flatMap((f) => [...readFileSync(f, "utf8").matchAll(/(?:^|[{;])\s*(--color-[\w-]+)\s*:/gm)].map((m) => `${rel(f)}: ${m[1]}`));
    expect(writes, "change the colour in theme.css (and its pairs in contrast.ts), not in a component or page").toEqual([`${rel(join(SHARED, "Page.css"))}: --color-muted`]);
  });

  test("the border classes draw --hairline, so the base layer can thin dividers", () => {
    // Tailwind 4.3.3 copies --default-border-width's value into each class. Were it to write var(--default-border-width)
    // instead, that would resolve once at the root, to 1px, and every divider would quietly draw 1px again.
    const thick = ["border", "border-t", "border-b", "border-y", "divide-y", "divide-x"].filter((cls) => !(css(cls) ?? "").includes("var(--hairline"));
    expect(thick, "these classes no longer read var(--hairline): see the lines group in theme.css").toEqual([]);
  });

  test("every component documents itself and closes its variants", () => {
    const missing: string[] = [];
    for (const f of COMPONENTS) {
      const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(f, "utf8"))?.[1] ?? "";
      if (!/^\/\*\*[\s\S]*?\*\//.test(front.trim())) missing.push(`${rel(f)}: start the frontmatter with a /** doc comment */`);
      if (!/\b(?:interface|type)\s+Props\b/.test(front)) missing.push(`${rel(f)}: declare Props`);
      if (/\bclass\??\s*:\s*string/.test(front)) missing.push(`${rel(f)}: no class prop (never restyle from outside; add a variant)`);
    }
    expect(missing).toEqual([]);
  });
});

describe(`${RULES} names only classes that exist`, () => {
  const design = readFileSync(resolve(WEB, "..", RULES), "utf8");
  const section = (title: string) => {
    const start = design.indexOf(`\n## ${title}`);
    if (start < 0) return "";
    const next = design.indexOf("\n## ", start + 1);
    return design.slice(start, next < 0 ? undefined : next);
  };

  test("the Need X, use Y table", () => {
    const table = section("Need X, use Y")
      .split("\n")
      .filter((l) => l.startsWith("|"))
      .map((l) => l.split("|")[2] ?? "")
      .join(" ");
    const named = [...table.matchAll(/`([^`]+)`/g)].flatMap((m) => (m[1] ?? "").split(/\s+/)).filter((w) => /^[a-z-][\w:/.%-]*$/.test(w) && classLike(w));
    expect(named.length).toBeGreaterThan(30);
    const wrong = named.filter((cls) => classProblem(cls, "index.astro")).map((cls) => `${cls}: ${classProblem(cls, "index.astro")}`);
    expect(wrong, "fix DESIGN.md or the theme").toEqual([]);
  });

  test("the variants and built-ins list: every name compiles", () => {
    expect(VARIANTS.size, "a variant line in the builtins block").toBeGreaterThan(15);
    expect(BUILT_INS.size, "a built-in line in the builtins block").toBeGreaterThan(100);
    expect(Object.keys(ALLOWED).sort(), "the block has two kinds, variant and built-in").toEqual(["built-in", "variant"]);
    const dead = [...[...VARIANTS].map((v) => `${v}:flex`), ...BUILT_INS].filter((cls) => css(cls) === null);
    expect(dead, "a listed name Tailwind cannot compile: fix the list in DESIGN.md").toEqual([]);
  });

  test("the component snippets", () => {
    const snippets = [...section("Components").matchAll(/```astro\n([\s\S]*?)```/g)].map((m) => m[1] ?? "");
    expect(snippets.length, "one snippet per component").toBeGreaterThanOrEqual(14);
    const errors = snippets.flatMap((s, i) => check(`DESIGN.md snippet ${i + 1}`, s));
    expect(errors).toEqual([]);
    for (const component of ["Button", "Badge", "Card", "Row", "Input", "Sheet", "Avatar", "Chip", "Sentence", "Page", "PageHead", "Tabs", "IconTile", "Meter"])
      expect(
        snippets.some((s) => s.includes(`<${component}`)),
        `a snippet for ${component}`,
      ).toBe(true);
  });
});
