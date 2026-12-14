import { Avatar, Style } from "@dicebear/core";
import bottts from "@dicebear/styles/bottts-neutral.json" with { type: "json" };
import glyphs from "@dicebear/styles/glyphs.json" with { type: "json" };

const draw = (style: Style, shape: RegExp) => (id: string): string | undefined =>
  shape.test(id) ? new Avatar(style, { seed: id.toLowerCase() }).toString() : undefined;

export const robot = draw(new Style(bottts), /^0x[0-9a-fA-F]{40}$/);
export const person = draw(new Style(glyphs), /^\w{1,15}$/);

/**
 * A robot's art for a share picture: bottts-neutral masks its texture to the whole 120 square, which the art's own clip
 * already does, and WebKit, drawing the picture onto a canvas (the studio's PNG, scripts/studio.js), lets that masked
 * group escape the tile's rounded clip: the texture showed past the tile's corners. Without the mask the art is the
 * same; one without it is returned as it is.
 */
export const unmasked = (svg: string): string =>
  svg.replace(/<mask id="([^"]+)"[^>]*><path [^>]*d="M0 0h120v120H0z"[^>]*\/><\/mask><g mask="url\(#\1\)">((?:(?!<\/?g[\s>])[\s\S])*)<\/g>/g, "<g>$2</g>");
