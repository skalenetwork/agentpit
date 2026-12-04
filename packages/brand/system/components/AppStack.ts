/**
 * AppStack's recipe: the classes and hooks the apps that run an agent carry as a row of overlapping tiles, shared by the
 * site's AppStack.astro and the console's AppStack.tsx, so the two never drift (DESIGN.md, Site parts). The look the
 * classes cannot say is AppStack.css, keyed on AppStack's own hooks (data-app-stack, data-app-stack-*).
 */

/** 6 (24px, beside a line of words) or 8 (32px, leading a card's section). */
export type AppStackSize = 6 | 8;

/** An app: its icon (a picture on its own tile), or its mark on a white tile (mark). */
export interface App {
  readonly label: string;
  readonly src: string;
  readonly mark: boolean;
}

/** The row: its class list and hooks; the size picks how far each tile tucks under the one before. */
export const appStack = ({ size }: { readonly size: AppStackSize }) => ({
  className: "flex shrink-0",
  hooks: { "data-app-stack": String(size) },
});

/** Each tile's box: ringed in paper (AppStack.css), so the overlap reads as a cut. */
export const appStackParts = {
  item: { className: "flex rounded-tile", hooks: { "data-app-stack-item": "" } },
} as const;
