/**
 * Colour maths for the design system: OKLCH and OKLab to sRGB, color-mix(), alpha compositing and WCAG 2.2 contrast,
 * plus the one list of contrast pairs the system promises. The brand test asserts every pair; the /kit pages print the
 * same numbers. Pure: no fs, no DOM.
 */
import { resolve, type Scheme, splitTop, type Theme } from "./tokens";

/** Gamma-encoded sRGB channels in 0-1, as a browser composites them. */
export type Rgb = [number, number, number];
export interface Rgba {
  rgb: Rgb;
  alpha: number;
}
type Lab = [number, number, number];

/** f applied to each of three channels, keeping the tuple type. */
const each = (v: [number, number, number], f: (x: number, i: 0 | 1 | 2) => number): [number, number, number] => [f(v[0], 0), f(v[1], 1), f(v[2], 2)];
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const decode = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);

export function oklabToRgb([L, a, b]: Lab): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear: Rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return each(linear, (x) => clamp(encode(x)));
}

export function rgbToOklab(rgb: Rgb): Lab {
  const [r, g, b] = each(rgb, decode);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

export function oklchToRgb(L: number, C: number, H: number): Rgb {
  const h = (H * Math.PI) / 180;
  return oklabToRgb([L, C * Math.cos(h), C * Math.sin(h)]);
}

const percent = (text: string) => (text.endsWith("%") ? Number(text.slice(0, -1)) / 100 : Number(text));

/**
 * One colour value with every var() and light-dark() already resolved: oklch(), #rrggbb, rgb(), black, white,
 * transparent, or color-mix(in oklab | srgb, a p%, b q%) of those, mixed premultiplied as browsers do.
 */
export function parseColor(text: string): Rgba {
  const value = text.trim();
  if (value === "transparent") return { rgb: [0, 0, 0], alpha: 0 };
  if (value === "black") return { rgb: [0, 0, 0], alpha: 1 };
  if (value === "white") return { rgb: [1, 1, 1], alpha: 1 };
  const byte = (at: number) => parseInt(value.slice(at, at + 2), 16) / 255;
  if (/^#[\da-f]{6}$/i.test(value)) return { rgb: [byte(1), byte(3), byte(5)], alpha: 1 };
  const space = /^(oklch|rgb)\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)\s*(?:\/\s*([\d.]+%?))?\s*\)$/.exec(value);
  if (space) {
    const [, kind, x = "", y = "", z = "", alpha = "1"] = space;
    const rgb: Rgb = kind === "oklch" ? oklchToRgb(percent(x), Number(y), Number(z)) : [Number(x) / 255, Number(y) / 255, Number(z) / 255];
    return { rgb, alpha: percent(alpha) };
  }
  const mix = /^color-mix\(([\s\S]*)\)$/.exec(value);
  if (mix) {
    const [method = "", first = "", second = "", ...rest] = splitTop(mix[1] ?? "");
    if (rest.length || !second) throw new Error(`contrast: color-mix() takes two colours: "${value}"`);
    const stop = (part: string) => {
      const m = /^([\s\S]*?)\s+([\d.]+%)$/.exec(part);
      return { color: parseColor(m?.[1] ?? part), share: m?.[2] ? percent(m[2]) : Number.NaN };
    };
    const [a, b] = [stop(first), stop(second)];
    if (Number.isNaN(a.share) && Number.isNaN(b.share)) a.share = b.share = 0.5;
    else if (Number.isNaN(a.share)) a.share = 1 - b.share;
    else if (Number.isNaN(b.share)) b.share = 1 - a.share;
    const total = a.share + b.share;
    const [p, q] = [a.share / total, b.share / total];
    const alpha = (p * a.color.alpha + q * b.color.alpha) * Math.min(1, total);
    if (alpha === 0) return { rgb: [0, 0, 0], alpha: 0 };
    const lab = method.trim() === "in oklab";
    const [ca, cb] = lab ? [rgbToOklab(a.color.rgb), rgbToOklab(b.color.rgb)] : [a.color.rgb, b.color.rgb];
    const mixed = each(ca, (x, i) => (p * a.color.alpha * x + q * b.color.alpha * cb[i]) / (p * a.color.alpha + q * b.color.alpha));
    return { rgb: lab ? oklabToRgb(mixed) : each(mixed, clamp), alpha };
  }
  throw new Error(`contrast: cannot read the colour "${value}"`);
}

/** A token or any colour expression (var(), light-dark(), color-mix()…) in one scheme. */
export function color(theme: Theme, expression: string, scheme: Scheme): Rgba {
  return parseColor(resolve(theme, expression, scheme));
}

/** fg laid over an opaque bg, in gamma-encoded sRGB as browsers composite. */
export function over(fg: Rgba, bg: Rgb): Rgb {
  return each(fg.rgb, (c, i) => fg.alpha * c + (1 - fg.alpha) * bg[i]);
}

export function luminance(rgb: Rgb): number {
  const [r, g, b] = each(rgb, decode);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG 2.2 contrast ratio of two opaque colours. */
export function ratio(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function hex(rgb: Rgb): string {
  return `#${rgb
    .map((c) =>
      Math.round(clamp(c) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** A colour as a hex, laid over its scheme's paper first when it is translucent (wash and line). */
export function swatch(theme: Theme, expression: string, scheme: Scheme): string {
  const fill = color(theme, expression, scheme);
  return hex(fill.alpha < 1 ? over(fill, color(theme, "var(--color-paper)", scheme).rgb) : fill.rgb);
}

/** The primary Button's hover fill. Button's own style writes the same mix: keep the two equal. */
export const PRIMARY_HOVER = "color-mix(in oklab, var(--color-ink) 88%, var(--color-paper))";

/**
 * Muted over the curtain. On a sky page Page.astro sets --color-muted to this, so the curtain pairs below check it, not
 * paper's muted. The web gate checks that Page writes exactly this value.
 */
export const SKY_MUTED = "var(--muted-sky)";

/**
 * The tint, the fill of what sits on paper (Cards, the podium's steps, fields, the copy field, secondary Buttons), as
 * theme.css's @utility tint writes it: read from the utility, never copied, so the pairs below check the fill on screen.
 * Not a colour token: a documented mix (3% of the navy into white; dark halfway from paper to the surface).
 */
export function tintFill(theme: Theme): string {
  const fill = theme.utilities.find((u) => u.name === "tint")?.decls["background-color"];
  if (!fill) throw new Error("contrast: theme.css has no @utility tint with a top-level background-color");
  return fill;
}

export interface Pair {
  scheme: Scheme;
  /** The text (or outline) colour token, such as "muted". */
  text: string;
  /** What it sits on, in words: "one wash over the curtain". */
  on: string;
  ratio: number;
  /** The least ratio the system promises: 4.5 for text, 3 for the focus outline, an IconTile's glyph and a disabled label. */
  min: number;
}

/**
 * The text colours every backdrop must carry. live is negative under another name, so it is covered by negative. quiet
 * is not here: it carries only disabled labels, and pairs() checks it on its own backdrops.
 */
const TEXT = ["ink", "muted", "accent", "positive", "negative"];

/** The expressive palette's five hues (theme.css, @group palette), each with a -tint. accent, positive and negative are its blue, green and red. */
export const PALETTE = ["amber", "orange", "violet", "pink", "teal"] as const;
/** Every tone that has a tint: the three signals and the palette. IconTile, Badge and the Meter take these. */
export const TINTED = ["accent", "positive", "negative", ...PALETTE] as const;

/**
 * Every contrast pair the system promises, from the tokens in theme.css and the darkest the sky field (the curtain)
 * gets behind reading text (`reading` in web/src/components/chips/fields.ts), and at night the brightest
 * (`readingNight`; the curtain follows the OS scheme). Wash may stack at most twice, and twice only on paper or as a
 * place Badge (a rank past the medals), so these backdrops are the deepest the components allow. Each tone on its own
 * tint (the Badge fills) is checked over paper. Muted over the curtain is SKY_MUTED, the value a sky page gives it.
 */
export function pairs(theme: Theme, curtain: Rgb, night?: Rgb): Pair[] {
  const out: Pair[] = [];
  const c = (expression: string, scheme: Scheme) => color(theme, expression, scheme);
  const solid = (expression: string, scheme: Scheme) => c(expression, scheme).rgb;
  const wash = (bg: Rgb, scheme: Scheme) => over(c("var(--color-wash)", scheme), bg);
  const line = (bg: Rgb, scheme: Scheme) => over(c("var(--color-line)", scheme), bg);
  const glass = (bg: Rgb, scheme: Scheme) => over(c("color-mix(in oklab, var(--color-surface) 72%, transparent)", scheme), bg);
  const push = (scheme: Scheme, text: string, on: string, bg: Rgb, min = 4.5, fg = `var(--color-${text})`) => out.push({ scheme, text, on, ratio: ratio(over(c(fg, scheme), bg), bg), min });

  const lightPaper = solid("var(--color-paper)", "light");
  const darkPaper = solid("var(--color-paper)", "dark");
  const darkSurface = solid("var(--color-surface)", "dark");
  const backdrops: [Scheme, string, Rgb][] = [
    ["light", "paper", lightPaper],
    ["light", "the curtain", curtain],
    ["light", "one wash over the curtain", wash(curtain, "light")],
    ["light", "two washes over paper", wash(wash(lightPaper, "light"), "light")],
    ["dark", "paper", darkPaper],
    ["dark", "surface", darkSurface],
    ["dark", "one wash over surface", wash(darkSurface, "dark")],
    ["dark", "two washes over paper", wash(wash(darkPaper, "dark"), "dark")],
    ...(night ? ([["dark", "the night curtain", night], ["dark", "one wash over the night curtain", wash(night, "dark")]] as [Scheme, string, Rgb][]) : []),
  ];
  const sky = (text: string, on: string) => (text === "muted" && on.includes("curtain") ? SKY_MUTED : undefined);
  for (const [scheme, on, bg] of backdrops) for (const text of TEXT) push(scheme, text, on, bg, 4.5, sky(text, on));
  // A place Badge (a rank past the medals, Badge's data-badge-place) is two washes over whatever it sits on, the curtain too.
  for (const [scheme, on, bg] of [["light", "the curtain", curtain], ...(night ? [["dark", "the night curtain", night]] : [])] as [Scheme, string, Rgb][])
    for (const text of ["ink", "muted"]) push(scheme, text, `two washes over ${on} (a place Badge)`, wash(wash(bg, scheme), scheme), 4.5, sky(text, "curtain"));

  // quiet is for disabled labels only. WCAG 1.4.3 exempts them, so quiet is held to 3:1 instead of 4.5: low enough to
  // sit clearly apart from muted (light 13 points lighter, dark 12 points darker), so a disabled ghost Button never
  // reads as an enabled one, and high enough to stay legible. Placeholders are muted. Promised on paper and surface
  // (light surface is paper) and on one wash over paper (a disabled fill). Two cases are not listed: a disabled fill in
  // a dark dialog (one wash over the surface) gets 2.95, and lifting dark quiet to pass it would bring it within 11
  // points of muted; a disabled fill set inside another wash (two washes over paper) gets 2.87 in light.
  for (const [scheme, on, bg] of [
    ["light", "paper", lightPaper],
    ["light", "one wash over paper", wash(lightPaper, "light")],
    ["dark", "paper", darkPaper],
    ["dark", "surface", darkSurface],
    ["dark", "one wash over paper", wash(darkPaper, "dark")],
  ] as [Scheme, string, Rgb][])
    push(scheme, "quiet", on, bg, 3);

  // The header capsule: glass over the sky (light pages) and over paper (dark pages).
  for (const text of ["ink", "muted"]) {
    push("light", text, "glass over the curtain", glass(curtain, "light"), 4.5, sky(text, "the curtain"));
    push("dark", text, "glass over paper", glass(darkPaper, "dark"));
    if (night) push("dark", text, "glass over the night curtain", glass(night, "dark"), 4.5, sky(text, "the curtain"));
  }
  // line is the hover fill of something already washed (the chip pill on the curtain; the kit's Copy on a code row),
  // under ink only.
  push("light", "ink", "line over the curtain", line(curtain, "light"));
  push("light", "ink", "line over one wash over paper", line(wash(lightPaper, "light"), "light"));
  push("dark", "ink", "line over one wash over paper", line(wash(darkPaper, "dark"), "dark"));
  // text-paper on the solid fills: the primary Button and its hover, accent, and negative (the danger Button is tinted).
  for (const scheme of ["light", "dark"] as Scheme[]) {
    const fills: [string, string][] = [
      ["ink", "var(--color-ink)"],
      ["the primary hover", PRIMARY_HOVER],
      ["accent", "var(--color-accent)"],
      ["negative", "var(--color-negative)"],
    ];
    for (const [on, fill] of fills) {
      push(scheme, "paper", on, solid(fill, scheme));
    }
  }
  // The focus outline needs 3:1 against what it sits on: paper, the curtain, the surface, and a wash (a Tabs track);
  // an invalid field's outline is negative on paper and on the surface.
  push("light", "accent", "paper (focus outline)", lightPaper, 3);
  push("light", "accent", "the curtain (focus outline)", curtain, 3);
  push("light", "accent", "one wash over paper (focus outline)", wash(lightPaper, "light"), 3);
  push("light", "negative", "paper (invalid focus outline)", lightPaper, 3);
  push("dark", "accent", "paper (focus outline)", darkPaper, 3);
  if (night) push("dark", "accent", "the night curtain (focus outline)", night, 3);
  push("dark", "accent", "surface (focus outline)", darkSurface, 3);
  push("dark", "accent", "one wash over paper (focus outline)", wash(darkPaper, "dark"), 3);
  push("dark", "negative", "paper (invalid focus outline)", darkPaper, 3);
  push("dark", "negative", "surface (invalid focus outline)", darkSurface, 3);
  // Tinted Badges: accent, positive and negative (live) on their own tint, over paper and over one wash (a Badge set
  // inside another wash, such as a code well or a disabled fill).
  for (const scheme of ["light", "dark"] as Scheme[]) {
    const paper = solid("var(--color-paper)", scheme);
    for (const tone of ["accent", "positive", "negative"]) {
      const tint = (bg: Rgb) => over(c(`var(--color-${tone}-tint)`, scheme), bg);
      push(scheme, tone, `its tint over paper`, tint(paper));
      push(scheme, tone, `its tint over one wash`, tint(wash(paper, scheme)));
    }
  }
  // The expressive palette. Each hue is a text colour on the interface's backdrops (paper, the dark surface and the
  // washes a Card or a code well adds), never on the curtain or glass: data pages are paper. On its own tint it passes
  // as text (a Badge) over paper and one wash. Every tint, the three signal tints too, carries an IconTile's glyph at
  // 3:1 (WCAG 1.4.11) and ink or muted text at 4.5:1 (a label set on a tint).
  for (const scheme of ["light", "dark"] as Scheme[]) {
    const paper = solid("var(--color-paper)", scheme);
    const backdrops: [string, Rgb][] =
      scheme === "light"
        ? [
            ["paper", paper],
            ["two washes over paper", wash(wash(paper, scheme), scheme)],
          ]
        : [
            ["paper", paper],
            ["surface", darkSurface],
            ["one wash over surface", wash(darkSurface, scheme)],
            ["two washes over paper", wash(wash(paper, scheme), scheme)],
          ];
    for (const hue of PALETTE) {
      for (const [on, bg] of backdrops) push(scheme, hue, on, bg);
      const tint = (bg: Rgb) => over(c(`var(--color-${hue}-tint)`, scheme), bg);
      push(scheme, hue, "its tint over paper", tint(paper));
      push(scheme, hue, "its tint over one wash", tint(wash(paper, scheme)));
    }
    for (const tone of TINTED) {
      const tint = over(c(`var(--color-${tone}-tint)`, scheme), paper);
      push(scheme, tone, "its tint over paper (IconTile glyph)", tint, 3);
      push(scheme, "ink", `${tone}-tint over paper`, tint);
      push(scheme, "muted", `${tone}-tint over paper`, tint);
    }
  }
  // The tint: what sits on paper (a Card, a podium step, a field, the copy field, a secondary or danger Button). Every
  // text colour and every hue reads on it as on paper; one wash over it is a field's or a tinted Button's hover (ink, or
  // negative on a danger one) and, in light, a Tabs track inside a Card (dark puts that track on paper). A danger Button
  // inside a Card or a dialog sits on paper or the surface, which the pairs above cover. A disabled label (a ghost Button
  // in a Card) holds 3:1, and so do the focus outlines. An IconTile in a Card keeps its tint over the fill, so each
  // tone's glyph is checked there at 3:1. Set-in things inside a Card take paper (a tone Badge its tint over paper),
  // which the pairs above cover. Not listed: a disabled field in a Card (one wash over the tint) gets 2.84 in light, as a
  // disabled fill set in a wash does; and muted on a tone tint over the tint (4.34 to 4.41 in light) is never on screen,
  // since a tone Badge there sits on paper.
  for (const scheme of ["light", "dark"] as Scheme[]) {
    const paper = solid("var(--color-paper)", scheme);
    const fill = over(c(tintFill(theme), scheme), paper);
    for (const text of [...TEXT, ...PALETTE]) push(scheme, text, "the tint", fill);
    for (const text of ["ink", "muted"]) push(scheme, text, "one wash over the tint", wash(fill, scheme));
    push(scheme, "negative", "one wash over the tint (a danger Button's hover)", wash(fill, scheme));
    for (const text of ["ink", "muted"]) push(scheme, text, "two washes over the tint (a place Badge in a Card)", wash(wash(fill, scheme), scheme));
    push(scheme, "quiet", "the tint", fill, 3);
    push(scheme, "accent", "the tint (focus outline)", fill, 3);
    push(scheme, "negative", "the tint (invalid focus outline)", fill, 3);
    for (const tone of TINTED) push(scheme, tone, "its tint over the tint (IconTile glyph)", over(c(`var(--color-${tone}-tint)`, scheme), fill), 3);
  }
  // Medal badges pin themselves to light, so ink stays navy on the fixed fills.
  for (const medal of ["gold", "silver", "bronze"]) push("light", "ink", medal, solid(`var(--color-${medal})`, "light"));
  return out;
}
