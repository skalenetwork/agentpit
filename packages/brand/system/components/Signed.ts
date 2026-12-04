/**
 * Signed's recipe: a signed number's class list and text, shared by the site's Signed.astro and the console's
 * Signed.tsx, so the two never drift (DESIGN.md, Signed). The one place a sign maps to a class.
 */
import { pct, signedDollars, tone } from "../../format";

export type SignedFormat = "pct" | "dollars";
export interface SignedLook {
  readonly value: number;
  /** pct: +12.34% (two decimals). dollars: +$1,234 (whole dollars). */
  readonly format: SignedFormat;
}

const tones = { up: "text-positive", down: "text-negative", flat: "text-muted" } as const;

/**
 * Tabular figures with a written sign, a gain in positive, a loss in negative, flat in muted. Dollars are coloured by
 * the whole dollars they print, so a change under 50 cents reads "$0" in muted, never in red or green.
 */
export const signed = ({ value, format }: SignedLook) => {
  // Whole dollars rounded half away from zero, as Intl prints them.
  const shown = format === "dollars" ? Math.sign(value) * Math.round(Math.abs(value)) : value;
  return {
    className: ["tabular-nums", tones[tone(shown)]].join(" "),
    text: format === "pct" ? pct(value) : signedDollars(value),
  };
};
