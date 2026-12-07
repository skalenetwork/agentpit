/**
 * The share images' colours (lib/share), read from the design system's own tokens (theme.css, through the brand's
 * contrast tools) so an image is the site's light or dark scheme exactly, never a copy of it; and their skies
 * (components/chips/fields, cardSky) as pictures of plain gradients for the renderer. blue is the one theme with no
 * scheme of its own: white type on the poster blue, and for the figures the dark scheme's tones (drawn for dark paper),
 * the gain and the loss lifted toward white until they read on its panels (lifted); the live dot keeps the dark
 * scheme's own.
 */
import css from "@agentpit/brand/system/theme.css?raw";
import { color, hex, oklabToRgb, over, parseColor, ratio, rgbToOklab, swatch } from "@agentpit/brand/system/contrast.ts";
import { parseTheme } from "@agentpit/brand/system/tokens.ts";
import { cardSky, type Rgb } from "../../components/chips/fields";
import type { Theme } from "./formats";
import { svgUri } from "./h";

const theme = parseTheme(css);
type Scheme = "light" | "dark";
const token = (name: string, scheme: Scheme) => swatch(theme, `var(--color-${name})`, scheme);

export const HUES = ["accent", "violet", "pink", "orange", "teal", "amber"] as const;
export type Hue = (typeof HUES)[number];

export interface Palette {
  readonly theme: Theme;
  /** The image's paper and its sky (an SVG as a data URI, laid over the paper under everything else). */
  readonly paper: string;
  readonly sky: string;
  readonly ink: string;
  readonly muted: string;
  /** Hairlines; a panel's fill (the tint, for rows and plates on the paper); a place past the medals (its coin, its
   * seat's top): two washes, translucent as the site lays them, so they show on any ground. */
  readonly line: string;
  readonly panel: string;
  readonly place: string;
  /** The flat plate a podium robot stands on (theme.css, --raised-stand). */
  readonly stand: string;
  readonly positive: string;
  readonly negative: string;
  /** The live dot (theme.css, --color-live): a dot, not type, so never lifted. */
  readonly live: string;
  readonly hue: Readonly<Record<Hue, string>>;
  readonly medal: readonly [string, string, string];
  /** The light scheme's paper and tints: a prize sticker is paper in every theme. */
  readonly sticker: { readonly paper: string; readonly ink: string; readonly tint: Readonly<Record<Hue, string>>; readonly hue: Readonly<Record<Hue, string>> };
  /** Whether type sits on a dark ground (dark and blue): robots get a lighter plate, shadows go deeper. */
  readonly night: boolean;
}

const hues = (scheme: Scheme) => Object.fromEntries(HUES.map((h) => [h, token(h, scheme)])) as Record<Hue, string>;
const tints = (scheme: Scheme) => Object.fromEntries(HUES.map((h) => [h, token(`${h}-tint`, scheme)])) as Record<Hue, string>;
const medal = [token("gold", "light"), token("silver", "light"), token("bronze", "light")] as const;
const sticker = { paper: token("paper", "light"), ink: token("ink", "light"), tint: tints("light"), hue: hues("light") };

const rgb = ([r, g, b]: Rgb, a = 1) => `rgba(${r}, ${g}, ${b}, ${a})`;
/** A translucent token as rgba, as the site lays it. */
const translucent = (expression: string, scheme: Scheme) => {
  const { rgb: [r, g, b], alpha } = color(theme, expression, scheme);
  return rgb([r, g, b].map((c) => Math.round(c * 255)) as Rgb, Number(alpha.toFixed(4)));
};
/** Two washes laid one over the other (the site's place Badge): the wash's colour at its doubled cover. */
const twoWashes = (scheme: Scheme) => {
  const { rgb: [r, g, b], alpha } = color(theme, "var(--color-wash)", scheme);
  return rgb([r, g, b].map((c) => Math.round(c * 255)) as Rgb, Number((1 - (1 - alpha) ** 2).toFixed(4)));
};

/**
 * A sky as a picture of w by h, its pools as plain radial gradients, the first pool on top. Each pool's stops run from
 * its core to the paper; drawn as a circle at its point whose stops are placed along the gradient's ray (to the
 * farthest corner, as CSS sizes a circle), the last stop the pool's own colour at nothing, so it fades into whatever is
 * under it without a grey edge. Not CSS background layers: satori draws each as a pattern masked by a circle that
 * reaches past the farthest corner, which resvg renders through layers the circle's size, about 70 MB and half a second
 * of an og card. Kept per sky and size.
 */
const skies = new Map<string, string>();
const skyOf = (key: keyof typeof cardSky, w: number, h: number): string => {
  const id = `${key}:${w}x${h}`;
  const kept = skies.get(id);
  if (kept) return kept;
  const pools = cardSky[key].pools.map(({ stops, at: [x, y], radius }, i) => {
    const far = Math.max(...[[0, 0], [w, 0], [0, h], [w, h]].map(([cx, cy]) => Math.hypot(cx! - x * w, cy! - y * h)));
    // A stop past the farthest corner runs on past it in CSS; the circle grows to keep it.
    const reach = radius * Math.max(w, h);
    const r = Math.max(far, reach);
    const last = stops.at(-1)![1];
    const ramp = stops.map(([t, c], k) => {
      const end = k === stops.length - 1;
      return `<stop offset="${((t * reach * 100) / r).toFixed(1)}%" stop-color="${rgb(end ? last : c)}" stop-opacity="${end ? 0 : 1}"/>`;
    });
    return `<radialGradient id="p${i}" gradientUnits="userSpaceOnUse" cx="${x * w}" cy="${y * h}" r="${r}">${ramp.join("")}</radialGradient>`;
  });
  const fills = pools.map((_, i) => `<rect width="${w}" height="${h}" fill="url(#p${i})"/>`).toReversed();
  const sky = svgUri(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${pools.join("")}</defs>${fills.join("")}</svg>`);
  skies.set(id, sky);
  return sky;
};

/** One scheme's own colours, for an object that keeps its scheme whatever the image's theme (a ticket by day or night). */
export interface Scheme_ {
  readonly paper: string;
  readonly ink: string;
  readonly muted: string;
  readonly line: string;
  readonly positive: string;
  readonly negative: string;
  readonly positiveTint: string;
  readonly negativeTint: string;
}
const schemeOf = (scheme: Scheme): Scheme_ => ({
  paper: token("paper", scheme),
  ink: token("ink", scheme),
  muted: token("muted", scheme),
  line: translucent("var(--color-line)", scheme),
  positive: token("positive", scheme),
  negative: token("negative", scheme),
  positiveTint: token("positive-tint", scheme),
  negativeTint: token("negative-tint", scheme),
});
export const schemes: Readonly<Record<Scheme, Scheme_>> = { light: schemeOf("light"), dark: schemeOf("dark") };

/** The blue theme's panel: white at a tenth, over the poster blue. */
const BLUE_PANEL = 0.1;
const bluePanel = over({ rgb: [1, 1, 1], alpha: BLUE_PANEL }, cardSky.blue.paper!.map((c) => c / 255) as Rgb);

/**
 * The blue theme's tone of a figure: the dark scheme's token mixed toward white (in oklab, as color-mix does) by the
 * least share at which it reads at 4.5:1 on a panel over the blue paper, so a +N or a return reads on a tile as it does
 * on dark paper. Computed here from the tokens, never picked by hand; white at the very most. That is the paper's own
 * blue: where the sky's bright pool lies under a panel the ground is lighter and a figure reads lower (as white does).
 */
const lifted = (name: "positive" | "negative"): string => {
  for (let share = 0; share < 100; share++) {
    const tone = hex(color(theme, `color-mix(in oklab, var(--color-${name}) ${100 - share}%, white)`, "dark").rgb);
    if (ratio(parseColor(tone).rgb, bluePanel) >= 4.5) return tone;
  }
  return "#ffffff";
};
const blueTones = { positive: lifted("positive"), negative: lifted("negative") };

/**
 * The sky's colour at a point of a w-by-h image, as skyOf draws it: the paper, then each pool over it from the
 * bottom layer up, each pool's stops along its ray to the farthest corner, fading out at its last.
 */
const skyAt = (key: keyof typeof cardSky, paper: Rgb, w: number, h: number, px: number, py: number): Rgb => {
  let ground: Rgb = paper.map((c) => c / 255) as Rgb;
  for (const { stops, at: [x, y], radius } of cardSky[key].pools.toReversed()) {
    const far = Math.max(...[[0, 0], [w, 0], [0, h], [w, h]].map(([cx, cy]) => Math.hypot(cx! - x * w, cy! - y * h)));
    const t = Math.hypot(px - x * w, py - y * h) / ((radius * Math.max(w, h)) / far) / far;
    const k = stops.findIndex(([s]) => s >= t);
    if (k === -1) continue;
    const last = k === stops.length - 1;
    const [s0, c0] = stops[Math.max(0, k - 1)]!;
    const [s1, c1] = stops[k]!;
    const f = k === 0 || s1 === s0 ? 1 : (t - s0) / (s1 - s0);
    const colour = c0.map((c, i) => (c + ((c1[i] ?? c) - c) * f) / 255) as Rgb;
    ground = over({ rgb: colour, alpha: last ? 1 - f : 1 }, ground);
  }
  return ground;
};

/**
 * Where secondary words sit on every image, as fractions of it: the band of the title's line (the status, the facts
 * and the stamp under the title) and a view's own labels near the top.
 */
const WORDS: readonly [number, number, number, number][] = [[0.04, 0.12, 0.8, 0.5]];
const quiet = new Map<string, string>();

/**
 * The secondary words' colour on an image: its scheme's muted (or, on blue, a pale blue) mixed toward its ink, in
 * oklab, by the least share at which it reads at 4.5:1 on the sky wherever such words sit (sampled over WORDS). So the
 * words stay a step under the title where the sky is calm and come up to it over a bright pool. Kept per theme and size.
 */
const mutedOn = (key: keyof typeof cardSky, paper: Rgb, quietest: Rgb, ink: Rgb, w: number, h: number): string => {
  const id = `${key}:${w}x${h}`;
  const kept = quiet.get(id);
  if (kept) return kept;
  const grounds = WORDS.flatMap(([x0, y0, x1, y1]) =>
    Array.from({ length: 36 }, (_, i) => skyAt(key, paper, w, h, (x0 + ((x1 - x0) * (i % 6)) / 5) * w, (y0 + ((y1 - y0) * Math.floor(i / 6)) / 5) * h)),
  );
  const [a, b] = [rgbToOklab(quietest), rgbToOklab(ink)];
  let tone = hex(ink);
  for (let share = 0; share <= 100; share += 2) {
    const mixed = oklabToRgb(a.map((v, i) => v + ((b[i] ?? v) - v) * (share / 100)) as typeof a);
    if (Math.min(...grounds.map((g) => ratio(mixed, g))) >= 4.5) {
      tone = hex(mixed);
      break;
    }
  }
  quiet.set(id, tone);
  return tone;
};
const rgb255 = (value: string): Rgb => parseColor(value).rgb.map((c) => Math.round(c * 255)) as Rgb;

/** The palette of a theme, its sky fitted to an image of w by h. */
export const palette = (name: Theme, w: number, h: number): Palette => {
  if (name === "blue") {
    const dark = hues("dark");
    return {
      theme: name,
      paper: rgb(cardSky.blue.paper!),
      sky: skyOf("blue", w, h),
      ink: "#ffffff",
      muted: mutedOn("blue", cardSky.blue.paper!, [191 / 255, 219 / 255, 254 / 255], [1, 1, 1], w, h),
      line: "rgba(255, 255, 255, 0.2)",
      panel: `rgba(255, 255, 255, ${BLUE_PANEL})`,
      place: "rgba(255, 255, 255, 0.16)",
      stand: "rgba(4, 14, 52, 0.35)",
      ...blueTones,
      live: token("live", "dark"),
      hue: { ...dark, accent: "#ffffff" },
      medal,
      sticker,
      night: true,
    };
  }
  const scheme: Scheme = name === "dark" ? "dark" : "light";
  const paper = token("paper", scheme);
  const night = scheme === "dark";
  return {
    theme: name,
    paper,
    sky: skyOf(night ? "night" : "light", w, h),
    ink: token("ink", scheme),
    muted: mutedOn(night ? "night" : "light", rgb255(paper), parseColor(token("muted", scheme)).rgb, parseColor(token("ink", scheme)).rgb, w, h),
    line: token("line", scheme),
    panel: night ? "rgba(255, 255, 255, 0.06)" : "rgba(255, 255, 255, 0.7)",
    place: twoWashes(scheme),
    stand: translucent("var(--raised-stand)", scheme),
    positive: token("positive", scheme),
    negative: token("negative", scheme),
    live: token("live", scheme),
    hue: hues(scheme),
    medal,
    sticker,
    night,
  };
};
