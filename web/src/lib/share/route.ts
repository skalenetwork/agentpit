/**
 * Every share image route's one shape (lib/share): load the subject from the API, read the options from the query,
 * draw it and answer as SVG (the studio's preview) or PNG (what is saved and shared, and a live og:image), cached by
 * URL for as long as the subject says. A subject the API does not know is a 404; a 503, which nothing caches, comes
 * only when the API does not answer and no last good copy is kept.
 */
import type { APIContext } from "astro";
import { type Size, sizes, picked, oneOf, type Theme, themes } from "./formats";
import type { Node } from "./h";
import { gone, image, type Kind } from "./serve";

/** What every share image takes from its query: the size (og only when asked by name), the theme, the stamp and a headline. */
export interface Common {
  readonly size: Size;
  readonly theme: Theme;
  readonly stamp: boolean;
  /** A headline in place of the subject's own, 64 characters at most. */
  readonly title?: string;
}

export const common = (q: URLSearchParams): Common => ({
  size: q.get("size") === "og" ? "og" : oneOf(q.get("size"), picked, "wide"),
  theme: oneOf(q.get("theme"), Object.keys(themes) as Theme[], "light"),
  stamp: q.get("stamp") !== "0",
  title: q.get("title")?.replace(/\s+/g, " ").trim().slice(0, 64) || undefined,
});

export interface Drawn {
  readonly node: Node;
  readonly size: Size;
  /** Seconds the image may be cached. */
  readonly maxAge: number;
}

/**
 * Answer a share image: load (null: no such subject, undefined: the API did not answer), then draw. unless answers
 * instead when the subject is not ready for the asked image (a race's final card before it is final).
 */
export const shareImage = async <T>(
  { cache }: APIContext,
  kind: Kind,
  load: () => Promise<T | null | undefined>,
  draw: (subject: T) => Drawn | Promise<Drawn>,
  unless?: (subject: T) => Response | undefined,
): Promise<Response> => {
  // Drop the page rule a share route falls under by path (/agents/share.png matches /agents/[address]): a 404 or 503
  // must not be cached, and an image is cached for as long as its subject says, without a page's stale window.
  cache.set(false);
  const subject = await load();
  if (subject === null) return gone(404);
  if (subject === undefined) return gone(503);
  const early = unless?.(subject);
  if (early) return early;
  const { node, size, maxAge } = await draw(subject);
  cache.set({ maxAge });
  return image(kind, node, sizes[size].w, sizes[size].h, maxAge);
};
