/**
 * Avatar's recipe: the classes and hooks an Avatar of these props carries, shared by the site's Avatar.astro and the
 * console's Avatar.tsx, so the two never drift (DESIGN.md, Avatar). The fills, the hairline, the ring and the brand
 * marks' size are Avatar.css.
 */
export type AvatarKind = "tile" | "owner" | "mark" | "brand";
/**
 * A spacing step (16 to 64px); "sticker": fill a chip's sticker box with a thin white die-cut ring (Chip uses it);
 * "fill": fill a box its parent sizes, with the usual hairline edge (a PageHead lead, a podium robot).
 */
export type AvatarSize = 4 | 6 | 8 | 12 | 16 | "sticker" | "fill";
export type AvatarBrand = "polymarket" | "hermes";
export interface AvatarLook {
  readonly kind: AvatarKind;
  readonly size: AvatarSize;
  /** brand only: whose mark, on whose fill. */
  readonly brand?: AvatarBrand;
}

/** What screen readers hear for a brand tile. */
export const avatarNames = { polymarket: "Polymarket", hermes: "Hermes" } as const;

const sizes = { 4: "size-4", 6: "size-6", 8: "size-8", 12: "size-12", 16: "size-16", sticker: "size-full", fill: "size-full" } as const;
// The picture: a mark keeps its own shape inside its tile (Avatar.css), a tile or owner picture covers its box.
const images = { mark: "size-full", cover: "size-full object-cover" } as const;

/**
 * The class list and data hooks, and the picture's classes. Pictures take no radius but the 26% tile or a circle. The
 * hairline edge (data-avatar-tile) is on every tile, owner and mark picture; brand tiles have their own fill and
 * stickers their ring (data-avatar-ring).
 */
export const avatar = ({ kind, size, brand }: AvatarLook) => {
  const box = `shrink-0 overflow-hidden ${kind === "owner" ? "rounded-full" : "rounded-tile"} ${sizes[size]}`;
  const className = `${kind === "mark" || kind === "brand" ? "grid place-items-center" : "block"} ${box}`;
  const hooks: Record<string, string | undefined> = {
    "data-avatar": kind,
    "data-avatar-ring": size === "sticker" ? "" : undefined,
    "data-avatar-tile": kind !== "brand" && size !== "sticker" ? "" : undefined,
    "data-avatar-mark": kind === "mark" ? "" : undefined,
    "data-avatar-brand": kind === "brand" ? brand : undefined,
  };
  return { className, hooks, image: kind === "mark" ? images.mark : images.cover };
};
