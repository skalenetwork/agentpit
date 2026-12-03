/**
 * IconTile, the React twin of the site's IconTile.astro: the same recipe (IconTile.ts) and sheet (IconTile.css). A small
 * rounded tile holding one lucide glyph in a colour that names a category or a kind of event. Never a button, never a
 * picture of a thing (that is an Avatar), never decoration. DESIGN.md, IconTile.
 *
 *   <IconTile tone="amber" size="sm"><Trophy /></IconTile>
 *   <IconTile tone="teal" size="lg" label="Trade"><ArrowLeftRight /></IconTile>
 *
 * The glyph is the child, any lucide-react icon with no props: the sheet sizes and strokes it over lucide's own width,
 * height and stroke-width attributes.
 */
import { type IconTileLook, iconTile } from "@agentpit/brand/system/components/IconTile.ts";
import type { ReactNode } from "react";

export type IconTileProps = IconTileLook & {
  /** Names the tile for screen readers when nothing beside it says what it means; without it the tile is hidden from them. */
  readonly label?: string;
  /** The glyph. */
  readonly children: ReactNode;
};

export const IconTile = ({ tone, size, label, children }: IconTileProps) => {
  const { className, hooks } = iconTile({ tone, size });
  return label ? (
    <span {...hooks} className={className} role="img" aria-label={label}>
      {children}
    </span>
  ) : (
    <span {...hooks} className={className} aria-hidden="true">
      {children}
    </span>
  );
};
