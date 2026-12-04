/**
 * PageHead's recipe: the classes and hooks of a page's head and its parts, shared by the site's PageHead.astro and the
 * console's PageHead.tsx, so the two never drift (DESIGN.md, PageHead). The look the classes cannot say is PageHead.css.
 */
/** An ancestor in the breadcrumb. */
export interface PageHeadCrumb {
  readonly label: string;
  readonly href: string;
}
/** under (the default): the meta line under the title. end: at the head's right end, in line with the title. */
export type PageHeadMetaAt = "under" | "end";
export interface PageHeadLook {
  /** A lead beside the title with a meta line: a lockup (theme.css, lockup), as tall as the words. */
  readonly lockup: boolean;
  /** What it says is from an earlier visit and is being fetched again (the console): dimmed (theme.css, data-refreshing) and busy. */
  readonly refreshing?: boolean;
}

const join = (...parts: (string | false)[]) => parts.filter(Boolean).join(" ");

/**
 * The class lists and data hooks, top to bottom: the header (data-refreshing and aria-busy while it is refreshing), the
 * crumbs (data-page-head-crumbs: 8px further off the title block), their list and items, the title row, the title block (data-page-head-lockup when it is a lockup, which sizes the lead,
 * data-page-head-lead), the words, the h1, the meta line, the actions box with the end meta, and the rows. The crumbs
 * and the meta lines are read, at the reading weight (data-read, the base layer's public hook).
 */
export const pageHead = ({ lockup, refreshing = false }: PageHeadLook) => ({
  className: "flex flex-col gap-4",
  hooks: { "data-refreshing": refreshing ? "" : undefined, "aria-busy": refreshing ? ("true" as const) : undefined },
  crumbs: { hooks: { "data-page-head-crumbs": "" } },
  trail: { className: "flex min-w-0 items-center gap-2 text-label", hooks: { "data-read": "" } },
  crumb: "flex shrink-0 items-center gap-2",
  crumbLink: "text-muted transition-colors hover:text-ink",
  slash: "text-muted",
  here: "min-w-0 truncate text-ink",
  row: "flex flex-wrap items-center justify-between gap-4",
  block: {
    className: join("flex min-w-0 items-center gap-4", lockup && "text-title"),
    hooks: { "data-page-head-lockup": lockup ? "" : undefined },
  },
  lead: { className: "flex shrink-0", hooks: { "data-page-head-lead": "" } },
  words: lockup ? "lockup" : "flex min-w-0 flex-col gap-1",
  title: join("text-title text-ink", !lockup && "break-words"),
  meta: { className: join("flex items-center gap-x-2 text-label text-muted", !lockup && "flex-wrap gap-y-1"), hooks: { "data-read": "" } },
  side: "flex flex-wrap items-center gap-2",
  end: { className: "flex flex-wrap items-center gap-x-2 gap-y-1 text-label text-muted", hooks: { "data-read": "" } },
  rows: "flex flex-col gap-4",
});
