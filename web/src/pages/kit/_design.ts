/**
 * Readers for the /kit pages: DESIGN.md's sections and theme.css's tokens, so the page renders the rules, the snippets
 * and every table from the files themselves instead of copying them. Not a route (the leading underscore), and never
 * read by Tailwind or the class gate, so no class names belong here.
 */
import { roles, type Theme, type Token, token } from "@agentpit/brand/system/tokens.ts";

/** A run of inline Markdown: plain text, `code` or **strong**. */
export interface Run {
  kind: "text" | "code" | "strong";
  text: string;
}

/** Splits one paragraph of Markdown into text, code and strong runs. Nothing else is interpreted. */
export function inline(md: string): Run[] {
  const runs: Run[] = [];
  const text = md.replace(/\s*\n\s*/g, " ");
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*/g;
  let at = 0;
  for (const m of text.matchAll(pattern)) {
    const start = m.index ?? 0;
    if (start > at) runs.push({ kind: "text", text: text.slice(at, start) });
    runs.push(m[1] !== undefined ? { kind: "code", text: m[1] } : { kind: "strong", text: m[2] ?? "" });
    at = start + m[0].length;
  }
  if (at < text.length) runs.push({ kind: "text", text: text.slice(at) });
  return runs;
}

/** The body of the "## title" section, up to the next "## " heading. Throws when the section is missing. */
export function section(md: string, title: string): string {
  const start = md.indexOf(`\n## ${title}\n`);
  if (start < 0) throw new Error(`kit: DESIGN.md has no "## ${title}" section`);
  const body = md.slice(md.indexOf("\n", start + 1) + 1);
  const next = body.indexOf("\n## ");
  return next < 0 ? body : body.slice(0, next);
}

/**
 * Every description theme.css gives a group id, in order. A group can run in both :root and @theme (materials, layout),
 * and tokens.ts keeps only the first description, so the page asks for the one it means.
 */
export function describe(css: string, id: string): string[] {
  return [...css.matchAll(/\/\*\s*@group\s+([\w-]+):\s*([\s\S]*?)\s*\*\//g)].filter((m) => m[1] === id).map((m) => (m[2] ?? "").replace(/\s+/g, " "));
}

/** The paragraph right after the "# " title. */
export function intro(md: string): string {
  const after = md.slice(md.indexOf("\n", md.indexOf("# ")) + 1).trim();
  return after.slice(0, after.indexOf("\n\n"));
}

/** The items of the first list in body ("- " or "1. "), each with its continuation lines joined. */
export function items(body: string): string[] {
  const out: string[] = [];
  let open = false;
  for (const line of body.split("\n")) {
    const start = /^(?:-|\d+\.)\s+(.*)$/.exec(line);
    if (start) {
      out.push(start[1] ?? "");
      open = true;
    } else if (open && /^\s+\S/.test(line)) out[out.length - 1] += ` ${line.trim()}`;
    else if (out.length && !line.trim()) open = false;
    else if (out.length) break;
  }
  return out;
}

/** The rows of the first Markdown table in body, the header row first, cells trimmed. */
export function table(body: string): string[][] {
  const lines = body.split("\n");
  const first = lines.findIndex((l) => l.startsWith("|"));
  const rows: string[][] = [];
  for (const line of lines.slice(first)) {
    if (!line.startsWith("|")) break;
    if (/^\|\s*-/.test(line)) continue;
    rows.push(line.slice(1, -1).split(" | ").map((cell) => cell.trim()));
  }
  return rows;
}

/** The fenced code blocks of one language in body, each with the paragraph just above it. */
export function fences(body: string, lang: string): { lead: string; code: string }[] {
  const fence = "`".repeat(3);
  const out: { lead: string; code: string }[] = [];
  let at = 0;
  for (;;) {
    const open = body.indexOf(`${fence}${lang}\n`, at);
    if (open < 0) return out;
    const start = open + fence.length + lang.length + 1;
    const close = body.indexOf(fence, start);
    const before = body.slice(0, open).trimEnd();
    out.push({ lead: before.slice(before.lastIndexOf("\n\n") + 2), code: body.slice(start, close).trimEnd() });
    at = close + fence.length;
  }
}

/** One component's lead paragraph and snippet from DESIGN.md. Throws when DESIGN.md has none. */
export function usage(md: string, name: string): { lead: string; code: string } {
  const found = snippets(md).get(name);
  if (!found) throw new Error(`kit: DESIGN.md has no snippet for ${name}`);
  return found;
}

/** The component snippets in DESIGN.md's Components section, by component name, with the line that describes it. */
export function snippets(md: string): Map<string, { lead: string; code: string }> {
  const out = new Map<string, { lead: string; code: string }>();
  for (const block of fences(section(md, "Components"), "astro")) {
    const name = /^\*\*(\w+)\*\*:\s*/.exec(block.lead);
    // A lead that opens on a plain word ("switching between views…") starts a sentence on the kit; one that opens on
    // `code` stays as written.
    const lead = block.lead.slice(name?.[0].length ?? 0);
    if (name?.[1]) out.set(name[1], { lead: lead.charAt(0).toUpperCase() + lead.slice(1), code: block.code });
  }
  return out;
}

/** The token scales the page draws, each read from theme.css by namespace. */
export function scales(theme: Theme) {
  return {
    colours: tokensIn(theme, "color"),
    spacing: tokensIn(theme, "spacing"),
    // The @theme heights (h-control, h-field); the derived :root --height-header is not a utility.
    heights: tokensIn(theme, "height").filter((t) => t.scope === "theme"),
    columns: tokensIn(theme, "container"),
    breakpoints: tokensIn(theme, "breakpoint"),
    radii: tokensIn(theme, "radius"),
    tilts: tokensIn(theme, "tilt"),
    durations: tokensIn(theme, "duration"),
    curves: tokensIn(theme, "ease"),
  };
}

/**
 * The tokens a kit page paints through a [data-*] rule of its own, because they have no utility. The page throws when
 * theme.css gains one of these kinds without a rule here and in that page's style, so a new token never shows blank.
 */
export const hooked = {
  primitives: ["--navy-100", "--navy-96", "--navy-21"],
  sky: ["--muted-sky"],
  // The partner fills with no Avatar tile: Polymarket and Hermes show on their own tiles instead.
  partners: ["--brand-claude", "--brand-chatgpt", "--brand-clawbits", "--brand-codex", "--brand-openclaw", "--brand-poke", "--brand-gemini", "--brand-vscode", "--brand-meta"],
  weights: ["--reveal-from", "--font-weight-normal", "--font-weight-display", "--font-weight-medium", "--font-weight-semibold"],
  durations: ["--duration-fast", "--duration-base", "--duration-slow"],
  curves: ["--ease-out", "--ease-in-out", "--ease-spring"],
} as const;

/** The kit page that paints each hooked kind. Astro scopes a page's style to its own file. */
const painter: Record<keyof typeof hooked, string> = {
  primitives: "pages/kit/colour/index.astro",
  sky: "pages/kit/colour/index.astro",
  partners: "pages/kit/colour/index.astro",
  weights: "pages/kit/type/index.astro",
  durations: "pages/kit/motion/index.astro",
  curves: "pages/kit/motion/index.astro",
};

/** Throws when a token of a hooked kind has no [data-*] rule on its page. */
export function unhooked(kind: keyof typeof hooked, tokens: readonly Token[]): void {
  const known: readonly string[] = hooked[kind];
  const missing = tokens.filter((t) => !known.includes(t.name)).map((t) => t.name);
  if (missing.length) throw new Error(`kit: add a [data-*] rule for ${missing.join(", ")} to ${painter[kind]} and list it in _design.ts`);
}

/** The tokens of one namespace ("spacing" for --spacing-*), in theme order. */
export function tokensIn(theme: Theme, namespace: string): Token[] {
  return theme.tokens.filter((t) => t.name.startsWith(`--${namespace}-`));
}

/** A token's key inside its namespace: "ink" for --color-ink, "4" for --spacing-4. */
export function key(token: Token, namespace: string): string {
  return token.name.slice(`--${namespace}-`.length);
}

/** A rem or px length in px at a 16px root, or null for anything else (a %, a calc()). */
export function px(value: string): number | null {
  const m = /^(-?[\d.]+)(rem|px)$/.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * (m[2] === "rem" ? 16 : 1);
}

/** An easing as an SVG path in a 100 by 100 box (time right, progress up), plus how far it overshoots. */
export function curve(value: string): { d: string; low: number; high: number } {
  const y = (v: number) => (100 - v * 100).toFixed(1);
  const bezier = /^cubic-bezier\(([^)]*)\)$/.exec(value.trim());
  if (bezier) {
    const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = (bezier[1] ?? "").split(",").map(Number);
    return { d: `M0 100C${x1 * 100} ${y(y1)} ${x2 * 100} ${y(y2)} 100 0`, low: Math.min(0, y1, y2), high: Math.max(1, y1, y2) };
  }
  const linear = /^linear\(([^)]*)\)$/.exec(value.trim());
  if (linear) {
    const points = (linear[1] ?? "").split(",").map(Number);
    const step = 100 / Math.max(1, points.length - 1);
    return {
      d: points.map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)} ${y(v)}`).join(""),
      low: Math.min(0, ...points),
      high: Math.max(1, ...points),
    };
  }
  throw new Error(`kit: cannot plot the easing ${value}`);
}

/** A token's length in px (--spacing-4 is 16). Throws when theme.css has no such px or rem token. */
export function length(theme: Theme, name: string): number {
  const value = px(token(theme, name)?.value ?? "");
  if (value === null) throw new Error(`kit: ${name} is not a px or rem length in theme.css`);
  return value;
}

/** A fixed type role's size and line height in px, written as type is: "13/20" for text-label. */
export function sizeOf(theme: Theme, role: string): { size: number; leading: number; label: string } {
  const found = roles(theme).find((r) => r.name === role);
  const size = px(found?.size ?? "");
  const leading = px(found?.leading ?? "");
  if (size === null || leading === null) throw new Error(`kit: ${role} is not a fixed role with a rem line height in theme.css`);
  return { size, leading, label: `${size}/${leading}` };
}

/**
 * The base table's row heights, as theme.css's base layer builds them: cells pad spacing-2 plus half of spacing-1 above
 * and below, around a text-fine head or a text-label cell, plus the rule under every row at 1x (1px; half a pixel on 2x).
 */
export function tableRows(theme: Theme, css: string): { head: number; row: number } {
  if (!css.includes("padding-block: calc(var(--spacing-2) + var(--spacing-1) / 2)")) throw new Error("kit: the base table's cell padding changed in theme.css; update tableRows() in _design.ts");
  const pad = length(theme, "--spacing-2") + length(theme, "--spacing-1") / 2;
  return { head: 2 * pad + sizeOf(theme, "text-fine").leading + 1, row: 2 * pad + sizeOf(theme, "text-label").leading + 1 };
}
