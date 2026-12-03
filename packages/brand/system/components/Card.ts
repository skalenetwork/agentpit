/**
 * Card's recipe: the classes and hooks of a Card's root and its parts, shared by the site's Card.astro and the console's
 * Card.tsx, so the two never drift (DESIGN.md, Card). The look the classes cannot say is Card.css.
 */
export type CardSize = "card" | "panel";
/**
 * One big figure: the value in tabular title type, an optional unit and a one-line sub. The value's colour comes from
 * its sign: "+12%" is positive, "−4%" negative, anything else ink.
 */
export interface CardFigure {
  readonly value: string;
  readonly unit?: string;
  readonly sub?: string;
  /** A signed amount at the start of the sub line, coloured by its sign ("−$5,114", "+12%"); the sub's words follow it in muted. */
  readonly change?: string;
}
export interface CardLook {
  readonly size: CardSize;
  /** A whole-card link: the card is the positioned box its title's press stretches over. */
  readonly link?: boolean;
  /** Tabs in the head's corner: below sm they take a line of their own under the title. */
  readonly control?: boolean;
}

// card: 16px radius and 20px padding; panel: 24px radius and 24px (32px from sm) padding.
const sizes = { card: "gap-3 rounded-card p-5", panel: "gap-4 rounded-panel p-6 sm:p-8" } as const;
const join = (...parts: (string | false)[]) => parts.filter(Boolean).join(" ");

/** A figure's colour from its sign: "+12%" positive, "−4%" negative, anything else ink. */
export const signed = (value: string) => (/^\+[$\d]/.test(value) ? "text-positive" : /^[−-][$\d]/.test(value) ? "text-negative" : "text-ink");

/**
 * The class lists and data hooks: the root (data-card, public: Row and theme rules read it) and every part, top to
 * bottom. The head is always one 24px line; the link is the title's whole-card press (data-card-link carries the size,
 * so a panel's wash takes its corners); the control box centres the Tabs on the head (data-card-control); the sub line
 * is read, at the reading weight (data-card-sub).
 */
export const card = ({ size, link = false, control = false }: CardLook) => ({
  className: join("flex flex-col tint", sizes[size], link && "relative"),
  hooks: { "data-card": "" },
  head: join("flex min-h-6 min-w-0 items-center gap-2 text-label whitespace-nowrap text-muted", control && "max-sm:flex-wrap max-sm:gap-y-3"),
  title: "min-w-0 truncate",
  link: { className: "press", hooks: { "data-card-link": size } },
  control: { className: "flex min-w-0 items-center max-sm:h-auto max-sm:w-full sm:ml-auto", hooks: { "data-card-control": "" } },
  /** The note slot's markup (a Live Badge, a w-12 Meter). */
  notes: "ml-auto flex shrink-0 items-center gap-3 tabular-nums",
  /** The note prop's words (a date, a count). */
  note: "ml-auto shrink-0 tabular-nums",
  figure: "flex min-w-0 flex-col gap-1",
  line: "flex min-w-0 items-baseline gap-1 overflow-hidden whitespace-nowrap",
  value: (value: string) => join("shrink-0 text-title tabular-nums", signed(value)),
  unit: "min-w-0 truncate text-label text-muted",
  sub: { className: "truncate text-label text-muted", hooks: { "data-card-sub": "" } },
  change: (value: string) => join("tabular-nums", signed(value)),
});
