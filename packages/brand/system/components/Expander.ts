/**
 * Expander's recipe: the classes and hooks the summary that opens a long list in place carries, and those of its parts,
 * shared by the site's Expander.astro and the console's Expander.tsx, so the two never drift (DESIGN.md, Need X, use
 * Y). The look the classes cannot say is Expander.css, keyed on Expander's own hooks (data-expander, data-expander-*).
 */
export type ExpanderUnder = "card" | "sheet";
export interface ExpanderLook {
  /** It stays once open, saying the fold; without, it goes once open. */
  readonly fold: boolean;
  /** Under a list, what it sits in: a step above it while shut, 16px in a Card, 8px in a Sheet. */
  readonly under?: ExpanderUnder;
}

/** The <summary>: its class list and hooks. */
export const expander = ({ fold, under }: ExpanderLook) => {
  const hooks: Record<string, string | undefined> = {
    "data-expander": "",
    "data-expander-folds": fold ? "" : undefined,
    "data-expander-under": under,
  };
  return { className: "flex cursor-pointer items-center gap-3", hooks };
};

/**
 * The parts: the hairline either side (rule), the pill between them (the tint, 28px), the label it says while shut,
 * the fold it says once open, and the chevron that turns over.
 */
export const expanderParts = {
  rule: { className: "flex-1", hooks: { "data-expander-rule": "" } },
  pill: { className: "flex h-control shrink-0 items-center gap-1 rounded-full tint pr-2 pl-3 text-label text-ink", hooks: { "data-expander-pill": "" } },
  shut: { hooks: { "data-expander-shut": "" } },
  open: { hooks: { "data-expander-open": "" } },
  chevron: { className: "size-4", hooks: { "data-expander-chevron": "" } },
} as const;
