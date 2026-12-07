/**
 * CodeInput's recipe: the classes and hooks of a one-time code's parts, shared by the site's CodeInput.astro and the
 * console's CodeInput.tsx, so the two never drift (DESIGN.md, CodeInput). The look the classes cannot say is
 * CodeInput.css, keyed on CodeInput's own hooks (data-code-input on the field, data-code-input-*).
 *
 * One real <input> holds the code, laid clear over a row of slots that only show it: taps, paste, autofill from an
 * email or a text, and the phone's own code suggestion all reach the one field, and a screen reader hears one field.
 */

/** How many digits a code has when nothing says otherwise: the sign-in's. */
export const CODE_LENGTH = 6;

/** Only the digits of what was typed, pasted or filled in, at most `length` of them. */
export const codeDigits = (raw: string, length: number) => raw.replace(/\D+/g, "").slice(0, length);

/** A slot: its place, the digit it shows ("" while empty), and whether the next digit lands in it. */
export interface CodeSlot {
  readonly at: number;
  readonly digit: string;
  readonly active: boolean;
}

/** The slots of a code: the active one is where the next digit goes, or the last once the code is whole. */
export const codeSlots = (value: string, length: number): readonly CodeSlot[] =>
  Array.from({ length }, (_, at) => ({ at, digit: value[at] ?? "", active: at === Math.min(value.length, length - 1) }));

/** The states the box carries as hooks, so the sheet can draw every slot from them. */
export interface CodeInputState {
  /** An error under the slots: every slot takes a negative edge, and the active one a negative ring. */
  readonly invalid: boolean;
  readonly disabled: boolean;
  /** The code is being checked: the slots dim and the field takes no input. */
  readonly pending: boolean;
  /** Draws the active slot as focused without focus: a static specimen's. */
  readonly focused: boolean;
}

const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" ");

/**
 * Every part, top to bottom: the group (the label, the box, the note), centred in its column; the label; the box, which
 * holds the slots and the field over them; the row of slots (aria-hidden: the field is what is read); one slot, a
 * circle on the tint (paper inside a Card; wash once disabled) with its digit in the title role; the field itself, clear
 * and over the whole row; and the note under it, a hint or an error in its place in negative. The note keeps its line
 * while empty, so the slots never move as an error or "Signing you in" comes and goes, and it is a polite live region,
 * so either is read out as it appears.
 */
export const codeInputParts = {
  group: "flex flex-col items-center gap-2 text-center",
  label: (hidden: boolean) => join("text-label text-muted", hidden && "sr-only"),
  box: ({ invalid, disabled, pending, focused }: CodeInputState) => ({
    className: "relative w-full",
    hooks: {
      "data-code-input-box": "",
      "data-code-input-invalid": invalid ? "" : undefined,
      "data-code-input-disabled": disabled ? "" : undefined,
      "data-code-input-pending": pending ? "" : undefined,
      "data-code-input-focus": focused ? "" : undefined,
    },
  }),
  slots: { className: "grid justify-center gap-2 select-none transition-opacity", hooks: { "data-code-input-slots": "" } },
  slot: ({ digit, active }: CodeSlot, disabled: boolean) => ({
    className: join("flex aspect-square w-full items-center justify-center rounded-full border text-title tabular-nums", disabled ? "bg-wash" : "tint text-ink"),
    hooks: { "data-code-input-slot": digit ? "filled" : "empty", "data-code-input-active": active ? "" : undefined },
  }),
  field: { className: "absolute inset-0 size-full", hooks: { "data-code-input": "" } },
  note: (error: boolean) => join("min-h-5 text-label", error ? "text-negative" : "text-muted"),
} as const;

/** The ids the parts point at: the note the field is described by. */
export const codeInputIds = (id: string) => ({ note: `${id}-note` });
