/**
 * Tabs' recipe: the classes and hooks a Tabs track and its items carry, shared by the site's Tabs.astro and the
 * console's Tabs.tsx, so the two never drift (DESIGN.md, Tabs). The look the classes cannot say is Tabs.css. Every hook
 * here is public: theme.css's tint steps a track holding data-tab, and the radio track's data-tabs is what a
 * data-tab-panels wrapper reads to show the checked item's data-panel.
 */
/** link: a view with its own URL. menu: a button opening a Sheet menu, with a chevron. radio: a label around its input. */
export type TabKind = "link" | "menu" | "radio";
export interface TabsLook {
  /** A radio group (the panels follow its checked item); otherwise a nav of links and menu items. */
  readonly radios: boolean;
}

// The track is concentric: a pill at p-1 around 28px pill items, 36px tall. shrink-0: beside a flexible sibling (a
// search field) it keeps its own width; max-w-full still lets it scroll when it is wider than its column.
const track = "inline-flex max-w-full shrink-0 items-center gap-1 overflow-x-auto rounded-full bg-wash p-1";
// relative: a radio's sr-only input is absolutely placed, so its label must contain it; otherwise the input sits in
// <body>'s coordinates, outside the track's scroll chain, and focusing it never scrolls an overflowing track. The item's
// height is in Tabs.css, not a class, so touch screens can raise it.
const item = "relative flex shrink-0 items-center rounded-full px-3 text-label whitespace-nowrap text-muted hover:text-ink current:bg-surface current:text-ink";
// A button or a label: the pointer says it is pressable (a link shows it already).
const pressable = `${item} cursor-pointer`;

/** The track: a nav of links, or with radios a radiogroup marked data-tabs. */
export const tabs = ({ radios }: TabsLook) => {
  const hooks: Record<string, string | undefined> = { "data-tabs": radios ? "" : undefined };
  return { className: track, hooks };
};

/** One item: the thumb when current (aria-current, or its input checked). */
export const tab = (kind: TabKind) => {
  const hooks: Record<string, string> = { "data-tab": "" };
  return { className: kind === "link" ? item : pressable, hooks };
};

/** A lucide glyph before the words, or the menu item's chevron after them: 16px, never squeezed. */
export const tabGlyph = "size-4 shrink-0";
/** A radio's input: visually hidden; its label carries the focus ring (Tabs.css). */
export const tabInput = "sr-only";
/** A radio's id, so a label elsewhere (a Meter legend row's for) can open its tab: bets-open. */
export const tabId = (name: string, value: string) => `${name}-${value}`;
