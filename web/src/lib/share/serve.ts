/**
 * The share image routes' one answer (lib/share): an image of a subject as SVG (the share sheet's preview, light and
 * quick: satori only) or PNG (what is saved, copied and shared, and a live og:image), cached by its URL for maxAge
 * seconds. A subject the API does not know is a 404; only when the API does not answer and no last good copy is kept
 * (lib/upstream), a 503 that nothing caches.
 */
import type { Node } from "./h";
import { toPng, toSvg } from "./render";

export type Kind = "svg" | "png";

export const gone = (status: 404 | 503) => new Response(null, { status, headers: { "cache-control": "no-store" } });

export const image = async (kind: Kind, node: Node, w: number, h: number, maxAge: number): Promise<Response> => {
  const body: BodyInit = kind === "svg" ? await toSvg(node, w, h) : ((await toPng(node, w, h)) as Uint8Array<ArrayBuffer>);
  return new Response(body, { headers: { "content-type": kind === "svg" ? "image/svg+xml" : "image/png", "cache-control": `public, max-age=${maxAge}` } });
};
