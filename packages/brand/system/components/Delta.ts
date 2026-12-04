/**
 * Delta's recipe: a move's class list, its mark and its words, shared by the site's Delta.astro and the console's
 * Delta.tsx, so the two never drift (DESIGN.md, Delta).
 */
export type DeltaUnit = "place" | "point";
export interface DeltaLook {
  /** Whole places or points, up positive. Rounded; null, 0 and anything under half are no move. */
  readonly by: number | null;
  readonly unit: DeltaUnit;
}

/** ▲ up in positive or ▼ down in negative, with the words a screen reader says ("up 3 places"); null for no move. */
export const delta = ({ by, unit }: DeltaLook) => {
  const n = by === null || !Number.isFinite(by) ? 0 : Math.round(Math.abs(by));
  if (n === 0) return null;
  const up = (by ?? 0) > 0;
  return {
    className: ["text-fine tabular-nums", up ? "text-positive" : "text-negative"].join(" "),
    mark: `${up ? "▲" : "▼"}${n}`,
    words: `${up ? "up" : "down"} ${n} ${unit}${n === 1 ? "" : "s"}`,
  };
};
