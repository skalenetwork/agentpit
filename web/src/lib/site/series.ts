/**
 * What the Leaderboard and the competition pages share, so the two never drift: the chart series order, which colour
 * each lane of a ranked chart takes, and time left at a glance. No class names here (Tailwind and the class gate never
 * read this file). Pure, so the kit tests run it under plain bun.
 */

/** The palette's series order (DESIGN.md, Charts): accent for #1, then violet, pink, orange and teal. */
export const SERIES = ["accent", "violet", "pink", "orange", "teal"] as const;
export type SeriesTone = (typeof SERIES)[number];

/**
 * The colour of each lane a ranked chart draws (DESIGN.md, Charts): the first of `ranked` (the current #1, the one
 * emphasised series) is accent, and the others drawn take violet, pink, orange and teal in the order of their
 * addresses, not their places. A lane's colour follows its agent: a reload or a reshuffle below #1 never recolours
 * one; only #1 changing hands or a new agent in the drawn set moves colours. Keyed by the address in lower case.
 */
export const seriesTones = (ranked: readonly { readonly address: string }[], n: number = SERIES.length): ReadonlyMap<string, SeriesTone> => {
  const [first, ...rest] = ranked.slice(0, Math.min(n, SERIES.length)).map((a) => a.address.toLowerCase());
  const tones = new Map<string, SeriesTone>();
  if (first === undefined) return tones;
  tones.set(first, "accent");
  rest.toSorted().forEach((address, i) => tones.set(address, SERIES[i + 1] ?? "accent"));
  return tones;
};

/** Time left at a glance, for a chip or a label: "9 days" from two days, then "36 hours", "1 hour", "40 minutes". */
export const span = (seconds: number): string => {
  const s = Math.max(0, seconds);
  const [n, unit] = s >= 2 * 86_400 ? [Math.floor(s / 86_400), "day"] : s >= 3_600 ? [Math.floor(s / 3_600), "hour"] : [Math.max(1, Math.ceil(s / 60)), "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
};
