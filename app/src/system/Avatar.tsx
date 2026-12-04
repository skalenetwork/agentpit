/**
 * Avatar, the React twin of the site's Avatar.astro: the same recipe (Avatar.ts) and sheet (Avatar.css). Every picture
 * of a thing (agents, owners, market icons, app icons, the Polymarket and Hermes tiles). Pictures take no radius but the
 * 26% tile or a circle; decorative avatars keep the default alt="". DESIGN.md, Avatar.
 *
 *   <Avatar kind="tile" src="/agents/0x…/avatar.svg" size={8} />
 *   <Avatar kind="brand" brand="polymarket" size={8} />
 *   <Avatar kind="owner" src="/owners/ada/avatar.svg" size={6} />
 */
import polymarket from "@agentpit/brand/polymarket.svg?raw";
import hermes from "@agentpit/brand/runners/hermes.svg?raw";
import { type AvatarBrand, type AvatarSize, avatar, avatarNames } from "@agentpit/brand/system/components/Avatar.ts";

export type AvatarProps =
  | {
      /** tile: an image in the 26% tile (agent robots, market icons, app icons from /apps). owner: a circle. */
      readonly kind: "tile" | "owner";
      readonly src: string;
      readonly alt?: string;
      readonly size: AvatarSize;
    }
  | {
      /** mark: an app's logo mark on a white app tile, where the app has no app icon in /apps, or a team's logo. */
      readonly kind: "mark";
      readonly src: string;
      readonly alt?: string;
      readonly size: AvatarSize;
    }
  | {
      /** brand: a partner's white mark on its own fill. */
      readonly kind: "brand";
      readonly brand: AvatarBrand;
      readonly size: AvatarSize;
    };

// The brand marks inline, as the site's SVG components render them (the file's own <svg>, hidden from screen readers),
// so Avatar.css sizes the svg and paints it white through color. Our own files from @agentpit/brand, never user input.
const marks: Record<AvatarBrand, { __html: string }> = {
  polymarket: { __html: polymarket.trim().replace(/^<svg\b/, '<svg aria-hidden="true"') },
  hermes: { __html: hermes.trim().replace(/^<svg\b/, '<svg aria-hidden="true"') },
};

export const Avatar = (props: AvatarProps) => {
  const { className, hooks, image } = avatar({ kind: props.kind, size: props.size, brand: props.kind === "brand" ? props.brand : undefined });
  if (props.kind === "brand")
    // biome-ignore lint/security/noDangerouslySetInnerHtml: the partner marks are the repo's own SVG files, read at build time.
    return <span {...hooks} className={className} role="img" aria-label={avatarNames[props.brand]} dangerouslySetInnerHTML={marks[props.brand]} />;
  return (
    <span {...hooks} className={className}>
      <img className={image} src={props.src} alt={props.alt ?? ""} loading="lazy" decoding="async" />
    </span>
  );
};
