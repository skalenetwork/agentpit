/**
 * Page's recipe: the classes and hooks of the document shell's header, main and footer, shared by the site's Page.astro
 * and the console's Page.tsx, so the two never drift (DESIGN.md, Page). The look the classes cannot say is Page.css.
 * Each part is { className, hooks }: spread the hooks on the element and set className as its class.
 */
export type PageSky = boolean | "top";
export type PageColumn = "page" | "text" | "none";
export interface PageLook {
  /** true: the curtain behind the whole page; "top": a data page's lit top; false: plain paper. */
  readonly sky: PageSky;
  /** page: a 1080px column with the gutter; text: a 720px reading column; none: a bare main (Sentence pages). */
  readonly column: PageColumn;
  /** Main fills the first screen under the header and holds its column in the middle of it (the console's sign-in). */
  readonly centred?: boolean;
}
export interface PagePart {
  readonly className: string;
  readonly hooks: Readonly<Record<string, string | undefined>>;
}

const part = (className: string, hooks: PagePart["hooks"] = {}): PagePart => ({ className, hooks });

/** The body's classes. The console's index.html writes the same list on its <body>. */
export const pageBody = "flex min-h-dvh flex-col text-body text-ink";

// The gutter sits outside the column, as in the header bar and the footer, so all three line up.
const columns = { page: "max-w-page", text: "max-w-text" } as const;

/**
 * The parts of a Page of this sky and column. Over the curtain (sky true) the header bar and the footer keep to the
 * Sentence column (data-page-over-sky), the footer on its own paper band. A centred main (data-page-centred, which
 * Page.css makes the first screen's height) stacks its column in the middle, padded the same above and below, so what
 * it holds sits in the true middle of the screen under the header.
 */
export const page = ({ sky, column, centred = false }: PageLook) => {
  const curtained = sky === true;
  const over = curtained ? "" : undefined;
  return {
    /** The skip link, first in the body. */
    skip: part("sr-only"),
    /** The header: a full-width bar at the top that folds into a floating glass capsule over the first 80px of scroll. */
    bar: part("fixed inset-x-0 top-0 z-10 px-4 sm:px-12", { "data-page-bar": "", "data-page-over-sky": over }),
    capsule: part("pointer-events-auto mx-auto mt-2 flex w-full max-w-text items-center justify-between gap-4 rounded-full glass pr-2 pl-4", { "data-page-capsule": "" }),
    /** The logo's link, half a control tall, and the mark in it (an svg in currentColor). */
    logo: part("flex text-ink", { "data-page-logo": "" }),
    mark: part("h-full w-auto"),
    /** The capsule's end: the nav, then the actions. */
    end: part("flex items-center gap-2"),
    nav: part("flex items-center gap-0 max-md:hidden"),
    /** The way into the console (My agents) and the primary (Join now; New agent in the console), which a phone finds in the menu instead. */
    actions: part("flex items-center gap-2 max-md:hidden"),
    /** The phone's menu button and its two glyphs (☰ while shut, ✕ while #site-menu is open). */
    toggle: part("flex md:hidden"),
    shut: part("size-5", { "data-page-shut": "" }),
    open: part("size-5", { "data-page-open": "" }),
    main: part(column === "none" ? "grow" : centred ? "flex grow flex-col justify-center px-4 py-8 sm:px-12" : "grow px-4 pt-8 pb-16 sm:px-12", {
      "data-page-main": "",
      "data-page-centred": centred ? "" : undefined,
    }),
    /** The column inside main; none has no column. */
    column: column === "none" ? undefined : part(["mx-auto w-full", columns[column]].join(" ")),
    /** Four short columns (headings ink at the interface weight, links muted at the reading weight), one fine-print bar
     * and the watermark. */
    footer: part(["overflow-hidden px-4 sm:px-12", curtained ? "fade-paper" : "pt-16"].join(" "), { "data-page-footer": "", "data-page-over-sky": over }),
    footerColumn: part(["mx-auto w-full", curtained ? "max-w-wide" : "max-w-page"].join(" ")),
    groups: part("grid grid-cols-2 gap-x-8 gap-y-8 sm:grid-cols-4"),
    group: part("flex flex-col items-start gap-2"),
    heading: part("mb-1 text-label text-ink", { "data-heading": "" }),
    link: part("text-label text-muted transition-colors hover:text-ink", { "data-read": "" }),
    fine: part("mt-12 flex flex-col gap-x-6 gap-y-3 border-t border-line pt-5 text-fine text-muted sm:flex-row sm:items-center sm:justify-between"),
    legal: part("flex flex-wrap gap-x-4 gap-y-1"),
    legalLink: part("transition-colors hover:text-ink"),
    /** Runs on SKALE, with SKALE's wordmark at 12px in ink. */
    runs: part("flex items-center gap-2 transition-colors hover:text-ink"),
    skale: part("h-3 w-auto text-ink"),
    note: part("mt-2 text-fine text-pretty text-muted"),
    noteLink: part("link transition-colors hover:text-ink"),
    /** The one place accent shows at reduced opacity: the logo as a watermark, fading downward. */
    watermark: part("mt-12 text-accent opacity-10 mask-b-from-45% max-sm:mb-6", { "data-page-watermark": "" }),
    watermarkMark: part("h-auto w-full"),
  };
};
