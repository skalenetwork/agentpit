/**
 * The token gate. Parses theme.css (through tokens.ts) and checks the limits the system promises: the caps on how
 * many tokens of each kind exist, the font weights against the font files, the fluid type sizes, every contrast pair,
 * and DESIGN.md against theme.css in both directions. No Tailwind: the class gate in web/src/components/system checks
 * the compiled classes. Every failure message says what to change.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { reading, readingNight } from "../../../web/src/components/chips/fields";
import { PALETTE, pairs, type Rgb, swatch, TINTED, tintFill } from "./contrast";
import { fluid, lightDark, parseTheme, resolve, roles, splitTop, type Theme, token, vocabulary } from "./tokens";

const css = readFileSync(join(import.meta.dir, "theme.css"), "utf8");
const design = readFileSync(join(import.meta.dir, "DESIGN.md"), "utf8");
const theme: Theme = parseTheme(css);
const named = (prefix: string) => theme.tokens.filter((t) => t.name.startsWith(prefix));

/** The fixed font cuts in web/public/fonts. A weight outside its cut would be synthesized or snapped. */
const CUTS: Record<string, [number, number]> = { "Allo UI": [400, 700], "Allo Display": [300, 700], Caveat: [400, 700] };

/**
 * The system's hard limits. Raising one is a design decision, not a fix.
 * roles went from 7 to 8 for the interface scale (15/24, 13/20, 12/16): the Sentence pages pin hero, display, title,
 * lead and small, so body and label alone could not hold three interface sizes, and 12/16 (badges, table heads,
 * captions) became text-fine. colors was full at 17 since quiet, the fourth text level, and went to 27 for the
 * expressive palette (the data pages read too quiet): five hues (amber, orange, violet, pink, teal), each a solid and a
 * tint, so icon tiles, categories, chart series and "closing soon" can carry colour by meaning. Blue, green and red
 * stay accent, positive and negative, so the palette adds exactly 2 x 5 = 10.
 * weights went from 4 to 5 for the title weight (data-page headings and figures a touch thinner than the interface's
 * 500, while the hero keeps medium and semibold): --font-weight-display, 470.
 */
const CAPS = { roles: 8, weights: 5, spacing: 10, radii: 5, materials: 3, durations: 3, curves: 3, colors: 27 };

/** Variables theme.css may read without defining: Tailwind's per-class overrides, Astro's Geist Mono and the registered --tilt and --hairline. */
const EXTERNAL = ["--tw-leading", "--tw-tracking", "--tw-font-weight", "--font-geist-mono", "--tilt", "--hairline", "--lockup", "--press-block", "--press-inline", "--press-radius", "--press-block-end", "--press-wash", "--press-ring"];

/** Groups whose tokens are colours, documented with light and dark hex columns. */
const COLOR_GROUPS = ["primitives", "colors", "palette", "partners", "sky"];

/** The fixed medal colours are the only colour tokens that are not light-dark() pairs. */
const FIXED_COLORS = ["--color-gold", "--color-silver", "--color-bronze"];

describe("theme.css is readable", () => {
  test("every declaration is parsed, grouped and commented", () => {
    const declared = css.split("\n").filter((line) => /^\s*--[\w-]+\s*:/.test(line)).length;
    expect(theme.tokens.length, "a declaration the parser missed: keep one declaration per line inside :root or @theme").toBe(declared);
    const missing = [
      ...theme.tokens.filter((t) => !t.group || !t.comment).map((t) => `${t.name}: needs a trailing /* comment */ and an @group above it`),
      ...theme.utilities.filter((u) => !u.group || !u.comment).map((u) => `@utility ${u.name}: needs a comment line directly above it and an @group`),
      ...theme.groups.filter((g) => !g.description).map((g) => `@group ${g.id}: describe it the first time it appears ("@group ${g.id}: …")`),
    ];
    expect(missing).toEqual([]);
  });

  test("every name appears once", () => {
    const names = [...theme.tokens.map((t) => t.name), ...theme.utilities.map((u) => u.name)];
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  test("every var() reads something theme.css defines", () => {
    const read = [...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1] ?? "");
    const undefinedNames = [...new Set(read)].filter((name) => !token(theme, name) && !EXTERNAL.includes(name));
    expect(undefinedNames, "define these in :root or @theme, or fix the name").toEqual([]);
  });
});

describe("the theme is closed", () => {
  test("@theme opens with --*: initial and keeps no --spacing multiplier", () => {
    expect(css).toMatch(/@theme static\s*\{\s*--\*:\s*initial;/);
    expect(token(theme, "--spacing"), "delete --spacing: only the ten --spacing-N keys exist").toBeUndefined();
  });

  test("every @theme key is in a known namespace", () => {
    expect(() => vocabulary(theme)).not.toThrow();
  });

  test("Tailwind's default keys are declared, since --*: initial removes them", () => {
    for (const name of ["--default-font-family", "--default-mono-font-family", "--default-border-width", "--default-transition-duration", "--default-transition-timing-function"]) {
      expect(token(theme, name)?.scope, `${name} must be an @theme key`).toBe("theme");
    }
    // The half-pixel dividers: every border utility draws --hairline, which the base layer thins on dividers only.
    expect(token(theme, "--default-border-width")?.value, "--default-border-width must read var(--hairline, 1px)").toContain("var(--hairline");
  });

  test("the caps hold", () => {
    const counts = {
      roles: theme.utilities.filter((u) => u.group === "roles").length,
      weights: theme.tokens.filter((t) => t.group === "weights").length,
      spacing: named("--spacing-").length,
      radii: named("--radius-").length + 1,
      materials: theme.utilities.filter((u) => u.group === "materials").length,
      durations: named("--duration-").length,
      curves: named("--ease-").length,
      colors: named("--color-").length,
    };
    const over = Object.entries(counts)
      .filter(([kind, n]) => n > CAPS[kind as keyof typeof CAPS])
      .map(([kind, n]) => `${kind}: ${n} > ${CAPS[kind as keyof typeof CAPS]}`);
    expect(over, "reuse an existing token instead of adding one").toEqual([]);
  });

  test("the palette is five hues, each a solid and its tint, and contrast.ts lists exactly them", () => {
    const palette = theme.tokens.filter((t) => t.group === "palette").map((t) => t.name.slice("--color-".length));
    expect(palette.filter((name) => !name.endsWith("-tint")), "contrast.ts PALETTE must list the palette group's hues, in order").toEqual([...PALETTE]);
    expect(palette, "every hue needs its -tint, right after it").toEqual(PALETTE.flatMap((hue) => [hue, `${hue}-tint`]));
  });

  test("colours are light-dark() pairs, except the fixed medals", () => {
    const bad = named("--color-")
      .filter((t) => !FIXED_COLORS.includes(t.name))
      .filter((t) => !t.value.startsWith("light-dark(") && !/^var\(--color-[\w-]+\)$/.test(t.value))
      .map((t) => `${t.name}: write light-dark(<light>, <dark>)`);
    expect(bad).toEqual([]);
    for (const name of FIXED_COLORS) expect(token(theme, name)?.value.startsWith("light-dark("), `${name} stays one fixed value`).toBe(false);
  });
});

describe("type", () => {
  const faces = Object.fromEntries(theme.faces.map((f) => [f.family, f]));
  const family = (name: string) => (splitTop(resolve(theme, `var(${name})`))[0] ?? "").replace(/^["']|["']$/g, "");

  test("the @font-face rules match the fixed cuts and their files exist", () => {
    expect(Object.keys(faces).sort()).toEqual(Object.keys(CUTS).sort());
    for (const face of theme.faces) {
      expect(face.weight, `${face.family}: font-weight must be its cut`).toEqual(CUTS[face.family] ?? [0, 0]);
      expect(existsSync(join(import.meta.dir, "../../../web/public", face.src)), `${face.src} is missing from web/public`).toBe(true);
    }
  });

  test("every family token starts with a face theme.css declares", () => {
    for (const name of ["--font-sans", "--font-display", "--font-hand"]) expect(CUTS[family(name)], `${name} starts with "${family(name)}"`).toBeDefined();
  });

  test("every weight sits inside the cut that uses it", () => {
    const inside = (face: string, weight: number) => {
      const [low, high] = CUTS[face] ?? [0, 0];
      return weight >= low && weight <= high;
    };
    const outside: string[] = [];
    for (const role of roles(theme)) if (!inside(role.family, role.weight)) outside.push(`${role.name}: ${role.weight} is outside ${role.family}`);
    const weight = (name: string) => Number(resolve(theme, `var(${name})`));
    for (const [name, faceNames] of [
      ["--font-weight-normal", ["Allo UI"]],
      ["--font-weight-medium", ["Allo UI"]],
      ["--font-weight-semibold", ["Allo UI", "Allo Display", "Caveat"]],
      ["--reveal-from", ["Allo Display"]],
    ] as [string, string[]][]) {
      for (const face of faceNames) if (!inside(face, weight(name))) outside.push(`${name}: ${weight(name)} is outside ${face}`);
    }
    expect(outside).toEqual([]);
  });

  test("each role sets family, size, line height, tracking and weight", () => {
    for (const role of roles(theme)) {
      expect(CUTS[role.family], `${role.name}: font-family must be --font-sans or --font-display`).toBeDefined();
      expect(role.leading, `${role.name}: line-height: var(--tw-leading, <value>)`).not.toBe("");
      expect(role.tracking, `${role.name}: letter-spacing: var(--tw-tracking, <value>em)`).toMatch(/^-?[\d.]+em$/);
      expect(role.weight, `${role.name}: font-weight: var(--tw-font-weight, var(--font-weight-…))`).toBeGreaterThan(0);
      expect(role.size, `${role.name}: sizes are rem or clamp(), never px`).toMatch(/^(clamp\(|[\d.]+rem$)/);
    }
  });

  test("fluid roles share one range, 640px to 1440px, and grow at most 2.5 times", () => {
    for (const role of roles(theme).filter((r) => r.size.startsWith("clamp("))) {
      const size = fluid(role.size);
      expect(size, `${role.name}: write clamp(<min>rem, <a>rem + <b>vw, <max>rem)`).not.toBeNull();
      if (!size) continue;
      const exact = (viewport: number) => {
        const m = /([-\d.]+)rem\s*\+\s*([\d.]+)vw/.exec(role.size);
        return m ? Number(m[1]) * 16 + (Number(m[2]) * viewport) / 100 : Number.NaN;
      };
      expect(Math.abs(exact(640) - size.min), `${role.name}: reach its minimum at 640px`).toBeLessThan(0.05);
      expect(Math.abs(exact(1440) - size.max), `${role.name}: reach its maximum at 1440px`).toBeLessThan(0.05);
      expect(size.max / size.min, `${role.name}: max at most 2.5 times min, for 200% zoom`).toBeLessThanOrEqual(2.5);
    }
  });

  test("html keeps Allo's features and never fakes bold", () => {
    expect(css).toMatch(/html\s*\{[^}]*font-feature-settings:\s*"calt" 1, "liga" 1;/);
    expect(css).toMatch(/html\s*\{[^}]*font-synthesis-weight:\s*none;/);
  });
});

describe("contrast", () => {
  const [red, green, blue] = reading;
  const core: Rgb = [red / 255, green / 255, blue / 255];
  const night: Rgb = [readingNight[0] / 255, readingNight[1] / 255, readingNight[2] / 255];
  const all = pairs(theme, core, night);

  test("covers both schemes and every text colour", () => {
    expect(all.some((p) => p.scheme === "dark")).toBe(true);
    for (const text of ["ink", "muted", "quiet", "accent", "positive", "negative", ...PALETTE]) expect(all.some((p) => p.text === text), `${text} has no pair`).toBe(true);
  });

  test("every promised pair passes WCAG 2.2", () => {
    const failing = all.filter((p) => p.ratio < p.min).map((p) => `${p.scheme} ${p.text} on ${p.on}: ${p.ratio.toFixed(2)} < ${p.min}`);
    expect(failing, "darken the text (or lighten the fill) in its light-dark() pair until it passes").toEqual([]);
  });

  test("the tint is a mix of existing tokens, not a colour token, and carries every text colour and glyph", () => {
    // Cards are tinted, no edge. The cap is full, so the fill is a documented mix in theme.css's @utility tint, which
    // contrast.ts reads; it may name tokens only, never a literal colour.
    const fill = tintFill(theme);
    expect(lightDark(fill), "write the tint as light-dark(<light>, <dark>)").not.toBeNull();
    expect(fill, "mix tokens (var(--navy-21), var(--color-surface)…), never a literal colour").not.toMatch(/oklch\(|oklab\(|rgba?\(|#[\da-f]{3,8}\b/i);
    expect(
      [...fill.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1] ?? "").filter((name) => !token(theme, name)),
      "the tint reads only theme tokens",
    ).toEqual([]);
    expect(theme.utilities.find((u) => u.name === "tint")?.group, "@utility tint sits in its own @group tint").toBe("tint");
    for (const scheme of ["light", "dark"] as const) {
      const on = (text: string, where: string) => all.some((p) => p.scheme === scheme && p.text === text && p.on === where);
      for (const text of ["ink", "muted", "accent", "positive", "negative", ...PALETTE]) expect(on(text, "the tint"), `${scheme} ${text} on the tint`).toBe(true);
      for (const tone of TINTED) expect(on(tone, "its tint over the tint (IconTile glyph)"), `${scheme} ${tone} glyph on its tint over the tint`).toBe(true);
    }
  });
});

describe("DESIGN.md matches theme.css", () => {
  const region = (name: string) => {
    const m = new RegExp(`<!-- ${name}:start -->([\\s\\S]*?)<!-- ${name}:end -->`).exec(design);
    if (!m?.[1]) throw new Error(`DESIGN.md has no <!-- ${name}:start --> … <!-- ${name}:end --> region`);
    return m[1];
  };
  const rows = region("tokens")
    .split("\n")
    .filter((line) => /^\|\s*`/.test(line))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
  const code = (cell = "") => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? "");
  const first = (cell = "") => code(cell)[0] ?? "";

  test("the vocabulary block lists exactly the theme's names", () => {
    const listed: Record<string, string[]> = {};
    for (const line of region("vocabulary").split("\n")) {
      const [kind, ...names] = line.trim().split(/\s+/);
      if (kind && !kind.startsWith("```")) listed[kind] = names.sort();
    }
    const actual = Object.fromEntries(Object.entries(vocabulary(theme)).map(([kind, names]) => [kind, [...names].sort()]));
    expect(listed, "update the vocabulary block in DESIGN.md to match theme.css").toEqual(actual);
  });

  test("the token tables document every token once, and nothing else", () => {
    const documented = rows.map((cells) => first(cells[0])).filter((name) => name.startsWith("--"));
    const names = theme.tokens.map((t) => t.name);
    expect(
      documented.filter((name, i) => documented.indexOf(name) !== i),
      "document each token once",
    ).toEqual([]);
    expect(
      names.filter((name) => !documented.includes(name)),
      "add a row to DESIGN.md's token tables",
    ).toEqual([]);
    expect(
      documented.filter((name) => !names.includes(name)),
      "remove the row, or add the token to theme.css",
    ).toEqual([]);
  });

  test("every documented value is the value in theme.css", () => {
    const wrong: string[] = [];
    for (const cells of rows) {
      const name = first(cells[0]);
      const t = token(theme, name);
      if (!t) continue;
      if (COLOR_GROUPS.includes(t.group)) {
        for (const [i, scheme] of [
          [1, "light"],
          [2, "dark"],
        ] as const) {
          const expected = swatch(theme, `var(${name})`, scheme);
          if (first(cells[i]) !== expected) wrong.push(`${name} ${scheme}: write \`${expected}\``);
        }
      } else {
        const shown = first(cells[1]);
        const ok = shown.endsWith("…") ? t.value.startsWith(shown.slice(0, -1).trimEnd()) : shown === t.value;
        if (!ok) wrong.push(`${name}: write \`${t.value}\` (or a prefix of it ending in …)`);
      }
    }
    for (const role of roles(theme)) {
      const row = rows.find((cells) => first(cells[0]) === role.name);
      if (!row) wrong.push(`${role.name}: add a row to the Type table`);
      else {
        const shown = row.flatMap(code);
        for (const value of [role.size, role.leading, role.tracking, String(role.weight)]) if (!shown.includes(value)) wrong.push(`${role.name}: show \`${value}\``);
        if (!row.includes(role.family)) wrong.push(`${role.name}: its family is ${role.family}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
