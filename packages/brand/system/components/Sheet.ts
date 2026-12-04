/**
 * Sheet's recipe: the classes and hooks a Sheet of these props carries, and those of its parts, shared by the site's
 * Sheet.astro and the console's Sheet.tsx, so the two never drift (DESIGN.md, Sheet). The look the classes cannot say
 * is Sheet.css, keyed on Sheet's own hooks (data-sheet-*).
 */
export type SheetKind = "dialog" | "menu" | "tooltip";
export type SheetAlign = "start" | "end";
export type SheetLook =
  | {
      readonly kind: "dialog";
      /** 960px instead of 544px; on a phone its actions stand two by two. */
      readonly wide?: boolean;
    }
  | { readonly kind: "menu" }
  | {
      readonly kind: "tooltip";
      /** Over its anchor and at once, for chart data. */
      readonly above?: boolean;
      /** Hung inward from the anchor's start or end edge instead of centred. */
      readonly align?: SheetAlign;
    };

// Enter: fade up 8px on the default transition (150ms ease-out); exit: fade only.
const motion = "transition transition-discrete not-open:opacity-0 starting:open:translate-y-2 starting:open:opacity-0";
// Every kind is the overlay material. A dialog is a bottom sheet below sm; its width and height caps are in Sheet.css.
const kinds = {
  dialog: `overlay m-auto w-full flex-col rounded-panel text-ink open:flex max-sm:mb-0 max-sm:max-w-none max-sm:rounded-b-none ${motion}`,
  menu: `overlay flex-col gap-1 rounded-panel p-1 text-ink open:flex ${motion}`,
  tooltip: "overlay pointer-events-none absolute rounded-full px-3 py-1 text-label whitespace-nowrap text-ink",
} as const;

/** The floating box: its class list and hooks. */
export const sheet = (look: SheetLook) => {
  const hooks: Record<string, string | undefined> =
    look.kind === "dialog"
      ? { "data-sheet-dialog": "", "data-sheet-wide": look.wide ? "" : undefined }
      : look.kind === "menu"
        ? { "data-sheet-menu": "" }
        : { "data-sheet-tip": "", "data-sheet-above": look.above ? "" : undefined, "data-sheet-align": look.align };
  return { className: kinds[look.kind], hooks };
};

// A menu item: a 40px pill at the reading weight (Sheet.css), washed on hover and when current.
const item = "flex h-field items-center rounded-full px-4 text-label whitespace-nowrap transition-colors hover:bg-wash current:bg-wash";

/**
 * The parts. A dialog: its head (the heading block, then the close button, which Sheet.css lifts 4px; a locked dialog
 * has none), the title, the muted sub (data-read, the reading weight), the body that scrolls and the actions. A menu:
 * its list and each link item, a 40px pill at the reading weight (an item that acts is sheetAction).
 */
export const sheetParts = {
  head: { className: "flex items-start justify-between gap-4", hooks: { "data-sheet-head": "" } },
  heading: { className: "flex min-w-0 flex-col gap-1" },
  title: { className: "text-body text-pretty", hooks: { "data-sheet-title": "" } },
  sub: { className: "text-label text-muted", hooks: { "data-read": "" } },
  body: { className: "flex min-h-0 flex-col gap-4 text-body", hooks: { "data-sheet-body": "" } },
  actions: { className: "justify-end gap-2", hooks: { "data-sheet-actions": "" } },
  list: { className: "flex flex-col" },
  item: { className: item, hooks: { "data-sheet-item": "" } },
} as const;

/** A menu item that acts: danger is a destructive one (Delete). */
export type SheetActionTone = "danger";

/**
 * A menu item that acts instead of linking (it opens a dialog, or in the console calls back): a <button> drawn exactly
 * as the link items are, spanning the menu as a link does (a button shrinks to its words otherwise); danger in negative.
 */
export const sheetAction = ({ tone }: { readonly tone?: SheetActionTone } = {}) => ({
  className: `${item} w-full cursor-pointer${tone === "danger" ? " text-negative" : ""}`,
  hooks: { "data-sheet-item": "" },
});

/** The dialog title's id, which the dialog's aria-labelledby points at. */
export const sheetTitleId = (id: string) => `${id}-title`;
