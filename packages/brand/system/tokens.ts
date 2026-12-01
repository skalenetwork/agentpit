/**
 * Reads the design system's theme.css into data, so the tests and the /kit pages take every token from the CSS itself
 * and nothing that documents a token can drift from it. Pure: pass the file's text (readFileSync in a test, a `?raw`
 * import in Astro). theme.css's header comment describes the layout this parser expects.
 */

/** root: a :root constant that components read through var(); theme: an @theme key that Tailwind turns into classes. */
export type Scope = "root" | "theme";
export type Scheme = "light" | "dark";

export interface Token {
  /** The id of the nearest "@group <id>" comment above it. */
  group: string;
  /** The custom property with its dashes, such as "--color-ink". */
  name: string;
  /** The value as written. */
  value: string;
  /** The halves of a light-dark() pair; both equal value for anything else. */
  light: string;
  dark: string;
  /** Its trailing comment: what it is for. */
  comment: string;
  scope: Scope;
}

export interface Utility {
  group: string;
  /** The class as written after @utility, such as "text-hero" or "tilt-*". */
  name: string;
  /** The comment line above it. */
  comment: string;
  /** Its top-level declarations (nested rules such as @supports or & h2 are left out). */
  decls: Record<string, string>;
}

export interface Face {
  family: string;
  src: string;
  weight: [number, number];
  display: string;
}

export interface Variant {
  name: string;
  selector: string;
  comment: string;
}

export interface Group {
  id: string;
  description: string;
}

export interface Theme {
  tokens: Token[];
  utilities: Utility[];
  faces: Face[];
  variants: Variant[];
  groups: Group[];
}

/** Splits on a separator outside parentheses, brackets, braces and quotes. */
export function splitTop(text: string, separator = ","): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === separator && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter((part) => part !== "");
}

/** The halves of a value that is exactly light-dark(a, b), or null. */
export function lightDark(value: string): [string, string] | null {
  const match = /^light-dark\(([\s\S]*)\)$/.exec(value.trim());
  if (!match) return null;
  const [light, dark, ...rest] = splitTop(match[1] ?? "");
  return light && dark && !rest.length ? [light, dark] : null;
}

/** The index just past the brace that closes the one at `open`. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i + 1;
  }
  throw new Error(`theme.css: unbalanced brace at offset ${open}`);
}

const GROUP = /\/\*\s*@group\s+([\w-]+)(?::\s*([\s\S]*?))?\s*\*\//g;
const DECL = /^\s*(--[\w-]+)\s*:\s*(.*?);\s*(?:\/\*\s*([\s\S]*?)\s*\*\/)?\s*$/;

export function parseTheme(css: string): Theme {
  const marks = [...css.matchAll(GROUP)].map((m) => ({ at: m.index ?? 0, id: m[1] ?? "", description: (m[2] ?? "").replace(/\s+/g, " ") }));
  const groupAt = (at: number) => marks.filter((m) => m.at < at).at(-1)?.id ?? "";
  const groups: Group[] = [];
  for (const mark of marks) {
    const known = groups.find((g) => g.id === mark.id);
    if (!known) groups.push({ id: mark.id, description: mark.description });
    else if (!known.description) known.description = mark.description;
  }

  const tokens: Token[] = [];
  for (const block of css.matchAll(/^(:root|@theme(?:\s+static)?)\s*\{/gm)) {
    const open = (block.index ?? 0) + block[0].length - 1;
    const end = closing(css, open);
    const scope: Scope = block[1] === ":root" ? "root" : "theme";
    let at = open + 1;
    for (const line of css.slice(open + 1, end - 1).split("\n")) {
      const [, name, written, comment = ""] = DECL.exec(line) ?? [];
      if (name && written !== undefined) {
        const value = written.trim();
        const pair = lightDark(value);
        tokens.push({ group: groupAt(at), name, value, light: pair?.[0] ?? value, dark: pair?.[1] ?? value, comment, scope });
      }
      at += line.length + 1;
    }
  }

  const utilities: Utility[] = [];
  for (const m of css.matchAll(/(?:\/\*\s*((?:(?!\*\/)[\s\S])*?)\s*\*\/\s*\n)?^@utility\s+(-?[\w*-]+)\s*\{/gm)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    const body = css.slice(open + 1, closing(css, open) - 1).replace(/\/\*[\s\S]*?\*\//g, "");
    const decls: Record<string, string> = {};
    let depth = 0;
    let start = 0;
    for (let i = 0; i <= body.length; i++) {
      const c = body[i];
      if (c === "(" || c === "{") depth++;
      else if (c === ")") depth--;
      else if (c === "}" && --depth === 0) start = i + 1;
      else if ((c === ";" || i === body.length) && depth === 0) {
        const text = body.slice(start, i).trim();
        const colon = text.indexOf(":");
        if (colon > 0 && !/^[{@&]/.test(text)) decls[text.slice(0, colon).trim()] = text.slice(colon + 1).trim();
        start = i + 1;
      }
    }
    const comment = (m[1] ?? "").startsWith("@group") ? "" : (m[1] ?? "").replace(/\s+/g, " ");
    utilities.push({ group: groupAt(m.index ?? 0), name: m[2] ?? "", comment, decls });
  }

  const faces: Face[] = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => {
    const body = m[1] ?? "";
    const prop = (name: string) => new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(body)?.[1]?.trim() ?? "";
    const [low = 0, high = low] = prop("font-weight").split(/\s+/).map(Number);
    return { family: prop("font-family").replace(/^["']|["']$/g, ""), src: /url\(["']?([^"')]+)/.exec(body)?.[1] ?? "", weight: [low, high], display: prop("font-display") };
  });

  const variants: Variant[] = [...css.matchAll(/(?:\/\*\s*((?:(?!\*\/)[\s\S])*?)\s*\*\/\s*\n)?^@custom-variant\s+([\w-]+)\s+\((.*)\);\s*$/gm)].map((m) => ({
    name: m[2] ?? "",
    selector: m[3] ?? "",
    comment: (m[1] ?? "").startsWith("@group") ? "" : (m[1] ?? "").replace(/\s+/g, " "),
  }));

  return { tokens, utilities, faces, variants, groups };
}

/** The token called name ("--color-ink"), or undefined. */
export function token(theme: Theme, name: string): Token | undefined {
  return theme.tokens.find((t) => t.name === name);
}

/**
 * The value with every light-dark() reduced to the scheme's half and every var() of a theme token replaced by its
 * value, recursively. A var() the theme does not define (Tailwind's --tw-*, Astro's --font-geist-mono) falls back to
 * its fallback when it has one and is left as written otherwise.
 */
export function resolve(theme: Theme, value: string, scheme: Scheme = "light", seen: string[] = []): string {
  let out = "";
  let i = 0;
  while (i < value.length) {
    const fn = /^(light-dark|var)\(/.exec(value.slice(i));
    const kind = fn?.[1];
    if (!kind || /[\w-]/.test(value[i - 1] ?? "")) {
      out += value[i++];
      continue;
    }
    let depth = 0;
    let j = i + kind.length;
    for (; j < value.length; j++) {
      if (value[j] === "(") depth++;
      else if (value[j] === ")" && --depth === 0) break;
    }
    const args = splitTop(value.slice(i + kind.length + 1, j));
    if (kind === "light-dark") out += resolve(theme, args[scheme === "light" ? 0 : 1] ?? "", scheme, seen);
    else {
      const [name = "", ...fallback] = args;
      const known = token(theme, name);
      if (known && !seen.includes(name)) out += resolve(theme, known.value, scheme, [...seen, name]);
      else if (fallback.length) out += resolve(theme, fallback.join(", "), scheme, seen);
      else out += value.slice(i, j + 1);
    }
    i = j + 1;
  }
  return out;
}

export interface Role {
  /** The class, such as "text-hero". */
  name: string;
  comment: string;
  /** The first family in the stack, such as "Allo Display". */
  family: string;
  size: string;
  leading: string;
  tracking: string;
  weight: number;
}

/** The value a role reads when no class overrides it: the fallback inside var(--tw-…, x), or the value itself. */
function fallback(value: string): string {
  const m = /^var\(--tw-[\w-]+,\s*([\s\S]*)\)$/.exec(value.trim());
  return (m?.[1] ?? value).trim();
}

/** The type roles, in the order theme.css declares them, with their defaults resolved. */
export function roles(theme: Theme): Role[] {
  return theme.utilities
    .filter((u) => u.group === "roles")
    .map((u) => ({
      name: u.name,
      comment: u.comment,
      family: splitTop(resolve(theme, u.decls["font-family"] ?? ""))[0]?.replace(/^["']|["']$/g, "") ?? "",
      size: u.decls["font-size"] ?? "",
      leading: fallback(u.decls["line-height"] ?? ""),
      tracking: fallback(u.decls["letter-spacing"] ?? ""),
      weight: Number(resolve(theme, fallback(u.decls["font-weight"] ?? ""))),
    }));
}

/** A fluid size, clamp(a rem, b rem + c vw, d rem), in px at a 16px root; null when the size is not that form. */
export function fluid(size: string): { min: number; max: number; at: (viewport: number) => number } | null {
  const m = /^clamp\(\s*([\d.]+)rem\s*,\s*(-?[\d.]+)rem\s*\+\s*([\d.]+)vw\s*,\s*([\d.]+)rem\s*\)$/.exec(size.trim());
  if (!m) return null;
  const [min, base, vw, max] = [Number(m[1]) * 16, Number(m[2]) * 16, Number(m[3]), Number(m[4]) * 16];
  return { min, max, at: (viewport) => Math.min(max, Math.max(min, base + (vw * viewport) / 100)) };
}

/** Theme namespaces, each a prefix of an @theme key and the class family it feeds. */
const NAMESPACES: [string, string][] = [
  ["color", "--color-"],
  ["spacing", "--spacing-"],
  ["height", "--height-"],
  ["container", "--container-"],
  ["breakpoint", "--breakpoint-"],
  ["radius", "--radius-"],
  ["tilt", "--tilt-"],
  ["weight", "--font-weight-"],
  ["font", "--font-"],
  ["default", "--default-"],
];

/**
 * The closed vocabulary as names grouped by kind: each @theme namespace (color: paper, ink…), the role, material and
 * other utilities, the custom variants, and root: the :root constants. DESIGN.md's vocabulary block lists exactly this.
 */
export function vocabulary(theme: Theme): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (kind: string, name: string) => {
    out[kind] = [...(out[kind] ?? []), name];
  };
  for (const t of theme.tokens) {
    if (t.scope === "root") add("root", t.name);
    else {
      const ns = NAMESPACES.find(([, prefix]) => t.name.startsWith(prefix));
      if (!ns) throw new Error(`theme.css: ${t.name} is in no known namespace`);
      add(ns[0], t.name.slice(ns[1].length));
    }
  }
  for (const u of theme.utilities) add(u.group === "roles" ? "role" : u.group === "materials" ? "material" : "utility", u.name);
  for (const v of theme.variants) add("variant", v.name);
  return out;
}
