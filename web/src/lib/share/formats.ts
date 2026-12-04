/**
 * The share images' sizes and themes (lib/share; DESIGN.md, Sharing). A size is a social format at its own pixels:
 * wide 1600x900 (16:9, X and LinkedIn), square 1080x1080, tall 1080x1350 (4:5, the feeds), story 1080x1920 (9:16,
 * with the top and the foot kept clear for the app's own bars); og 1200x630 is the link preview a page's og:image
 * names, never offered in the picker. A theme is its paper: light (the share sky, the site's blues kept soft), dark
 * (the night sky) or blue (a deep poster blue, white type). Every option is a closed list, so an image's URL can only
 * ask for what is drawn here, and the renders cache by it.
 */

export const sizes = {
  wide: { label: "Horizontal", w: 1600, h: 900 },
  square: { label: "Square", w: 1080, h: 1080 },
  tall: { label: "Vertical", w: 1080, h: 1350 },
  story: { label: "Story", w: 1080, h: 1920 },
  og: { label: "Link preview", w: 1200, h: 630 },
} as const;
export type Size = keyof typeof sizes;
/** The sizes a person picks from, in the picker's order. */
export const picked: readonly Exclude<Size, "og">[] = ["wide", "square", "tall", "story"];

export const themes = { light: "Light", dark: "Dark", blue: "Blue" } as const;
export type Theme = keyof typeof themes;

/** How a size lays out: wide (og too) side by side, tall (story too) stacked, square in between. */
export type Shape = "wide" | "square" | "tall";
export const shapeOf = (size: Size): Shape => (size === "wide" || size === "og" ? "wide" : size === "square" ? "square" : "tall");

/** One of a closed list, else the fallback: every query value goes through this. */
export const oneOf = <T extends string>(value: string | null | undefined, list: readonly T[], fallback: T): T =>
  list.includes(value as T) ? (value as T) : fallback;
