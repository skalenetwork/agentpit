/**
 * Input's recipe: the classes and hooks of an Input's parts, shared by the site's Input.astro and the console's
 * Input.tsx, so the two never drift (DESIGN.md, Input). The look the classes cannot say is Input.css, keyed on Input's
 * own hooks (data-input on the field, data-input-*).
 */
/** text: a single-line field. copy: a read-only one-line value with a Copy button. block: multi-line code or a prompt in a well. */
export type InputKind = "text" | "copy" | "block";
/** The single-line types a text field takes; search adds a leading ⌕. */
export type InputType = "text" | "search" | "email" | "url" | "password" | "tel" | "number";

const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" ");

/**
 * Every part, top to bottom: the group (the label, the field, the note), the label (a <label> on a text field, a span
 * the copy kinds point at), the text field's box, its ⌕ and the <input>; the copy field (a tinted pill, Copy at its
 * end) and its value; the block's well, its code and the Copy inside it at its top end; the Copy button itself (relative
 * and data-input-hit: on a touch screen its hit area grows to 44px, as an sm Button's does) and the hint under the
 * field. The copy field is tinted (paper inside a Card), not washed, so its button hovers to wash like the block's.
 */
export const inputParts = {
  group: "flex flex-col gap-2",
  label: (hidden: boolean) => join("text-label text-muted", hidden && "sr-only"),
  caption: "text-label text-muted",
  box: "relative flex items-center text-label",
  glyph: "pointer-events-none absolute inset-y-0 left-3 flex items-center text-body text-muted",
  field: (search: boolean) => ({
    className: join("h-field w-full rounded-full border tint placeholder:text-muted disabled:placeholder:text-quiet", search ? "pr-4 pl-8" : "px-4"),
    hooks: { "data-input": "" },
  }),
  copy: { className: "flex h-field min-w-0 items-center gap-2 rounded-full border tint pl-4", hooks: { "data-input-field": "" } },
  value: (mono: boolean) => join("min-w-0 flex-1 truncate text-label text-ink select-all", mono && "font-mono"),
  /** The Copy button's holder, hidden until a clipboard is there (copy.js, or the twin, unhides it). */
  holder: "shrink-0",
  well: { className: "relative", hooks: { "data-input-well": "" } },
  /**
   * One line per line of the value: whitespace-pre would show any indentation inside the <p>, and the copy would take
   * it. A wrapped block keeps the value's own line breaks (pre-wrap) and breaks a long word or URL at the edge.
   */
  code: (wrap: boolean) => ({
    className: join("rounded-card bg-wash text-label font-mono text-ink", wrap ? "break-words whitespace-pre-wrap" : "whitespace-pre"),
    hooks: { "data-input-code": "" },
  }),
  /** The <code> inside the well: it scrolls a long line sideways, unless the block wraps. */
  scroll: (wrap: boolean) => (wrap ? undefined : "block overflow-x-auto"),
  wellCopy: { className: "absolute", hooks: { "data-input-well-copy": "" } },
  button: { className: "relative h-control cursor-pointer rounded-full px-3 text-label text-muted transition-colors hover:bg-wash hover:text-ink", hooks: { "data-input-hit": "" } },
  /** The hint, or an error in its place in negative. */
  hint: (error: boolean) => ({ className: join("text-label", error ? "text-negative" : "text-muted"), hooks: { "data-input-hint": "" } }),
} as const;

/** The ids the parts point at: the label the copy kinds' group is named by, and the note the field is described by. */
export const inputIds = (id: string) => ({ label: `${id}-label`, note: `${id}-note` });
