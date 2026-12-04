/**
 * Badge's recipe: the classes and hooks a Badge of these props carries, shared by the site's Badge.astro and the
 * console's Badge.tsx, so the two never drift (DESIGN.md, Badge). The look the classes cannot say is Badge.css.
 */
export type BadgeTone = "neutral" | "ink" | "accent" | "positive" | "negative" | "live" | "amber" | "orange" | "violet" | "pink" | "teal";
export type BadgeSize = "sm" | "lg" | "xl";
export interface BadgeLook {
  readonly tone?: BadgeTone;
  readonly rank?: number;
  readonly dot?: boolean;
  readonly size?: BadgeSize;
  /** No words of its own: the site's default slot is empty, the console's children are absent. */
  readonly empty: boolean;
}

// Neutral words sit on wash; a coloured word sits on a soft tint of its own colour, so the tone reads at a glance.
const tones = {
  neutral: "bg-wash text-muted",
  ink: "bg-wash text-ink",
  accent: "bg-accent-tint text-accent",
  positive: "bg-positive-tint text-positive",
  negative: "bg-negative-tint text-negative",
  live: "bg-negative-tint text-live",
  amber: "bg-amber-tint text-amber",
  orange: "bg-orange-tint text-orange",
  violet: "bg-violet-tint text-violet",
  pink: "bg-pink-tint text-pink",
  teal: "bg-teal-tint text-teal",
} as const;
// Medal fills are fixed in both schemes, so the badge pins itself to light: ink stays navy on gold (9.28:1).
const medals: Record<number, string> = {
  1: "bg-gold text-ink scheme-only-light",
  2: "bg-silver text-ink scheme-only-light",
  3: "bg-bronze text-ink scheme-only-light",
};
const round = "inline-grid shrink-0 place-items-center rounded-full tabular-nums";
const pill = "inline-flex shrink-0 items-center gap-1 rounded-full whitespace-nowrap";
// A pill: 20px with fine type (sm, and xl, which is for coins), or 24px with label type (lg).
const sizes = { sm: "h-5 px-2 text-fine", lg: "h-6 px-3 text-label" } as const;
/** The leading dot, in the badge's colour; live's pulses (Badge.css). */
const dot = "size-2 shrink-0 rounded-full bg-current";

/**
 * The class list and data hooks, and the parts' classes. A podium's place (a rank at lg or xl, with no words of its
 * own) is a coin: the numeral alone, round. Past the medals (4 and up) a rank is a place: two washes over whatever it
 * sits on (data-badge-place, Badge.css), a Card's tint too, so #4 and #5 read beside the medals; a coin is still its
 * step's headline, so it reads in ink. data-badge carries the size: a lockup's line holding one keeps its box
 * (theme.css, lockup).
 */
export const badge = ({ tone, rank, dot: dotted = false, size = "sm", empty }: BadgeLook) => {
  const live = tone === "live";
  const coin = rank !== undefined && empty && size !== "sm";
  const medal = rank !== undefined && medals[rank] !== undefined;
  const place = rank !== undefined && !medal;
  const fill = rank !== undefined ? (medals[rank] ?? (coin ? "text-ink" : "text-muted")) : tones[tone ?? "neutral"];
  const className = (coin ? [round, fill] : [pill, size === "lg" ? sizes.lg : sizes.sm, rank !== undefined && "tabular-nums", fill]).filter(Boolean).join(" ");
  const hooks: Record<string, string | undefined> = {
    "data-badge": size,
    "data-coin": coin ? "" : undefined,
    "data-badge-medal": coin && medal ? "" : undefined,
    "data-badge-place": place ? "" : undefined,
  };
  return {
    /** Render the coin: the numeral alone, with "#" for screen readers only (sr). */
    coin,
    className,
    hooks,
    /** The leading dot, or undefined when it has none (always on for live). */
    dot: !coin && (dotted || live) ? { className: dot, hooks: { "data-badge-pulse": live ? "" : undefined } as Record<string, string | undefined> } : undefined,
    /** The words a bare rank pill shows ("#n"), or undefined when the badge has its own. */
    label: rank !== undefined && empty && !coin ? `#${rank}` : undefined,
    /** The coin's "#", heard and not seen. */
    sr: "sr-only",
  };
};
