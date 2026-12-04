/**
 * Row's recipe: the classes and hooks a Row of these props carries, and those of its parts, shared by the site's
 * Row.astro and the console's Row.tsx, so the two never drift (DESIGN.md, Row). The look the classes cannot say is
 * Row.css, keyed on Row's own hooks (data-row-*) and the public data-row, which Card and Sheet read.
 */
import { signed } from "./Card";

/**
 * default: 52px rows (72px with a sub). dense: 44px rows for facts and settings. figure: 64px rows for a few headline
 * figures in a Card, the title as the muted key over the value.
 */
export type RowDensity = "default" | "dense" | "figure";
export interface RowLook {
  readonly density: RowDensity;
  /** A sub under the title (in a figure row, after the value). */
  readonly sub?: boolean;
  /** Something in the lead slot. */
  readonly lead?: boolean;
  /** The title is pressable: a link (href) or a button that opens a dialog. */
  readonly link?: boolean;
  /** A long title and sub wrap instead of truncating (rows without a lead). */
  readonly wrap?: boolean;
}

const join = (...parts: (string | false)[]) => parts.filter(Boolean).join(" ");

/**
 * The class list and data hooks of the row (className, hooks) and of each part. A two-line row (a default row with a
 * sub) breathes: 14px above and below and 4px between the title and the sub, 72px in all; a one-line row is 52px, a
 * dense one 44px, a figure row 64px (Row.css sets the room). A two-line row beside a picture is a lockup: the words take
 * the picture's 32px, one line each (theme.css, lockup). A dense row without a link is a fact: the title is its key.
 */
export const row = ({ density, sub = false, lead = false, link = false, wrap = false }: RowLook) => {
  const twoLine = density === "default" && sub;
  const lockup = twoLine && lead;
  const key = density === "dense" && !link;
  const fit = lockup ? "" : wrap ? "break-words" : "truncate";
  const hooks: Record<string, string | undefined> = {
    "data-row": density,
    "data-row-lead": lead ? "" : undefined,
    "data-row-two-line": twoLine ? "" : undefined,
    "data-row-lockup": lockup ? "" : undefined,
  };
  return {
    className: "relative flex items-center gap-3",
    hooks,
    /** The rank before the lead, in muted tabular figures. */
    rank: "w-6 shrink-0 text-label tabular-nums text-muted",
    /** A figure row: the key over the value and its sub. */
    figure: {
      words: "flex min-w-0 flex-1 flex-col",
      link: { className: "press truncate text-label text-muted", hooks: { "data-row-link": "", "data-row-key": "" } },
      button: { className: "press cursor-pointer truncate text-left text-label text-muted", hooks: { "data-row-link": "", "data-row-key": "" } },
      key: { className: "truncate text-label text-muted", hooks: { "data-row-key": "" } },
      line: "flex min-w-0 items-baseline gap-1 whitespace-nowrap",
      /** The value at 15/24, coloured by its sign. */
      value: (value: string) => join("shrink-0 text-body tabular-nums", signed(value)),
      sub: { className: "min-w-0 truncate text-label text-muted", hooks: { "data-row-sub": "" } },
    },
    /** A default or dense row: the title over the sub. */
    words: lockup ? "lockup flex-1" : join("flex min-w-0 flex-1 flex-col", twoLine && "gap-1"),
    link: { className: join("press text-label text-ink", fit), hooks: { "data-row-link": "" } },
    button: { className: join("press cursor-pointer text-left text-label text-ink", fit), hooks: { "data-row-link": "" } },
    title: join("text-label", fit, key ? "text-muted" : "text-ink"),
    sub: { className: join("text-label text-muted", fit), hooks: { "data-row-sub": "" } },
    /** The value over the meta, on the row's two lines in a lockup. */
    column: join("shrink-0 items-end", lockup ? "lockup" : "flex flex-col"),
    stacked: (value: string) => join("text-right text-label tabular-nums", signed(value)),
    meta: "text-right text-fine tabular-nums whitespace-nowrap text-muted",
    /** The one value on the right, without a meta. */
    value: (value: string) => join("shrink-0 text-right text-label tabular-nums", signed(value)),
    arrow: { className: "shrink-0 text-label text-muted", hooks: { "data-row-arrow": "" } },
  };
};
