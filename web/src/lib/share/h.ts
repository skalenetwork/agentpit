/**
 * The share images' building blocks for the renderer (satori): plain element objects, so a view is ordinary
 * TypeScript. Every box is a flex box (satori lays out flex only, and asks for it on any box with more than one
 * child); children may be nested arrays, and nothing (null, false, undefined) is dropped.
 */

export type Style = Record<string, string | number>;
export interface Node {
  readonly type: string;
  readonly props: Record<string, unknown>;
}
export type Child = Node | string | number | null | undefined | false | readonly Child[];

const kids = (children: readonly Child[]): (Node | string)[] =>
  children.flatMap((c) => (Array.isArray(c) ? kids(c as readonly Child[]) : c === null || c === undefined || c === false ? [] : [typeof c === "number" ? String(c) : (c as Node | string)]));

/** A box: flex, a row unless the style says otherwise. */
export const box = (style: Style | Record<string, string | number | undefined>, ...children: Child[]): Node => {
  const list = kids(children);
  const clean = Object.fromEntries(Object.entries(style).filter(([, v]) => v !== undefined));
  return { type: "div", props: { style: { display: "flex", ...clean }, children: list.length === 1 ? list[0] : list } };
};

/** A picture (a data URI or an absolute URL), w by h. */
export const pic = (src: string, w: number, h: number, style: Style = {}): Node => ({
  type: "img",
  props: { src, width: Math.round(w), height: Math.round(h), style: { width: Math.round(w), height: Math.round(h), ...style } },
});

/** An SVG string as a data URI. */
export const svgUri = (svg: string): string => {
  const bytes = new TextEncoder().encode(svg);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/svg+xml;base64,${btoa(bin)}`;
};
