/**
 * IconTile's recipe: the classes and hooks an IconTile of these props carries, shared by the site's IconTile.astro and
 * the console's IconTile.tsx, so the two never drift (DESIGN.md, IconTile). The glyph's size, stroke and the sun's gold
 * disc are IconTile.css.
 */
export type IconTileTone = "neutral" | "accent" | "positive" | "negative" | "amber" | "orange" | "violet" | "pink" | "teal" | "sun";
export type IconTileSize = "sm" | "lg";
export interface IconTileLook {
  readonly tone: IconTileTone;
  readonly size: IconTileSize;
}

const shape = "inline-flex shrink-0 items-center justify-center rounded-tile";
// Each tone's tint under its own solid; written out whole so Tailwind and the class gate see every class.
const tones = {
  neutral: "bg-wash text-muted",
  accent: "bg-accent-tint text-accent",
  positive: "bg-positive-tint text-positive",
  negative: "bg-negative-tint text-negative",
  amber: "bg-amber-tint text-amber",
  orange: "bg-orange-tint text-orange",
  violet: "bg-violet-tint text-violet",
  pink: "bg-pink-tint text-pink",
  teal: "bg-teal-tint text-teal",
  // Amber's own tint and outline (its glyph passes 3:1 there), the disc filled gold (data-icon-tile-sun, IconTile.css).
  sun: "bg-amber-tint text-amber",
} as const;
const sizes = { sm: "size-6", lg: "size-8" } as const;

/** The class list and data hooks: data-icon-tile carries the size, which sets the glyph (16px in sm, 20px in lg). */
export const iconTile = ({ tone, size }: IconTileLook) => {
  const className = `${shape} ${sizes[size]} ${tones[tone]}`;
  const hooks: Record<string, string | undefined> = {
    "data-icon-tile": size,
    "data-icon-tile-sun": tone === "sun" ? "" : undefined,
  };
  return { className, hooks };
};
