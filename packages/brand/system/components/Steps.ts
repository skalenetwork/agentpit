/**
 * Steps' recipe: the classes and hooks a short how-to down a rail carries, and those of its parts, shared by the site's
 * Steps.astro and the console's Steps.tsx, so the two never drift (DESIGN.md, Site parts). The look the classes cannot
 * say is Steps.css, keyed on Steps' own hooks (data-steps, data-steps-*).
 */

/** The <ol>. */
export const steps = { className: "flex flex-col", hooks: { "data-steps": "" } } as const;

/**
 * The parts: a step (the li); its mark (the numbered 24px paper dot over the hairline rail to the next one); its words
 * (a title in ink, a body in muted under it); and the outcome at the end, on a positive dot with a check, its words
 * semibold in positive.
 */
export const stepsParts = {
  step: { className: "flex gap-3", hooks: { "data-steps-step": "" } },
  mark: "flex shrink-0 flex-col items-center",
  dot: "grid size-6 place-items-center rounded-full bg-paper text-fine tabular-nums text-ink",
  rail: { className: "grow border-l border-line", hooks: { "data-steps-rail": "" } },
  words: { className: "flex min-w-0 flex-col gap-1 text-label", hooks: { "data-steps-words": "" } },
  title: "text-ink",
  body: "text-muted",
  doneDot: "grid size-6 shrink-0 place-items-center rounded-full bg-positive-tint text-positive",
  check: "size-4",
  doneWords: { className: "min-w-0 text-label font-semibold text-positive", hooks: { "data-steps-words": "" } },
} as const;

/** A step: a short imperative or what happens, or a title with a line under it in muted. */
export type Step = string | { readonly title: string; readonly body?: string };
