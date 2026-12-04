/**
 * MarketTile's recipe: the market's topic icon and the classes of the edged tile that holds it when Polymarket sends no
 * picture, shared by the site's MarketTile.astro and the console's MarketTile.tsx, so the two never drift (DESIGN.md,
 * Rules 7). With a picture it is an Avatar tile. No sheet: the classes say it all.
 */
import { type MarketIcon, marketIcon } from "../../marketIcon";

export type { MarketIcon };
export type MarketTileSize = 8 | 12 | 16;
export interface MarketTileLook {
  /** The market's question or event title: picks the fallback icon. */
  readonly title: string;
  readonly category: string | null;
  readonly size: MarketTileSize;
}

const sizes = { 8: "size-8", 12: "size-12", 16: "size-16" } as const satisfies Record<MarketTileSize, string>;

/** The fallback: an edged tile in the picture's size (the edge included), its 16px topic glyph muted (glyph, icon). */
export const marketTile = ({ title, category, size }: MarketTileLook) => ({
  className: `grid shrink-0 place-items-center rounded-tile border border-line text-muted ${sizes[size]}`,
  glyph: "size-4",
  icon: marketIcon({ question: title, category }),
});
