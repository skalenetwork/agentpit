/**
 * Button's recipe: the classes and hooks a Button of these props carries, shared by the site's Button.astro and the
 * console's Button.tsx, so the two never drift (DESIGN.md, Button). The look the classes cannot say is Button.css.
 */
export type ButtonTone = "primary" | "secondary" | "danger" | "ghost" | "nav";
export type ButtonSize = "sm" | "lg";
export interface ButtonLook {
  readonly tone: ButtonTone;
  readonly size: ButtonSize;
  /** A square holding only a symbol or an icon. */
  readonly icon?: boolean;
  readonly disabled?: boolean;
}

const shape = "relative inline-flex shrink-0 items-center justify-center gap-2 rounded-full whitespace-nowrap";
const sizes = { sm: "h-control text-label px-3", lg: "h-field text-label px-4" } as const;
// An icon-only Button sets no role: its glyph size comes from data-button-icon (16px at sm, 20px at lg).
const squares = { sm: "h-control aspect-square", lg: "h-field aspect-square" } as const;
// primary's navy fill is in Button.css, so that its hover can mix toward paper. secondary sits on paper, so it takes the
// tint (which lays one wash over itself on hover); its 1px edge is line in Button.css and transparent under the tint,
// which hands it back in a dialog or menu. danger is the secondary in negative: a destructive action (Leave a race,
// Delete agent, the confirm in its dialog), never a red fill.
const tones = {
  primary: "text-paper",
  secondary: "border tint text-ink",
  danger: "border tint text-negative",
  ghost: "text-muted hover:bg-wash hover:text-ink current:bg-wash current:text-ink",
  nav: "text-ink hover:bg-wash current:bg-wash",
} as const;
// Disabled: the quiet text level, on wash for the filled tones (the secondary and danger drop their edge).
const off = { primary: "bg-wash text-quiet", secondary: "bg-wash text-quiet", danger: "bg-wash text-quiet", ghost: "text-quiet", nav: "text-quiet" } as const;
const symbol = "text-ink hover:bg-wash";

/**
 * The class list and data hooks. Weight: a primary, secondary or danger lg Button is semibold, so the big touch target
 * carries the most weight; at sm they keep the label's interface weight, since a row of 28px semibold pills reads heavy.
 * Ghost stays at the interface weight; the header's nav links go one lighter, to the reading weight (data-button-nav).
 */
export const button = ({ tone, size, icon = false, disabled = false }: ButtonLook) => {
  const tinted = tone === "secondary" || tone === "danger";
  const heavy = (tone === "primary" || tinted) && size === "lg";
  const className = [shape, icon ? squares[size] : sizes[size], disabled ? off[tone] : icon && tone === "ghost" ? symbol : tones[tone], heavy && "font-semibold"]
    .filter(Boolean)
    .join(" ");
  const hooks: Record<string, string | undefined> = {
    "data-button": "",
    "data-button-fill": !disabled && tone === "primary" ? "" : undefined,
    "data-button-edge": !disabled && tinted ? "" : undefined,
    "data-button-press": disabled ? undefined : "",
    "data-button-nav": tone === "nav" ? "" : undefined,
    "data-button-icon": icon ? size : undefined,
    "data-button-hit": !disabled && size === "sm" ? "" : undefined,
  };
  return { className, hooks };
};
