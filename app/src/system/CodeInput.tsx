/**
 * CodeInput, the React twin of the site's CodeInput.astro: the same recipe (CodeInput.ts) and sheet (CodeInput.css),
 * so it looks and behaves the same. A one-time code (the sign-in's six digits): one real <input>, clear over a row of
 * slots that show the digits, so taps, paste, autofill from an email or a text and the phone's code suggestion all
 * reach the one field. DESIGN.md, CodeInput.
 *
 *   <CodeInput label="6-digit code" labelHidden name="code" value={code} onChange={setCode} onComplete={check} error={fault} />
 *
 * It keeps digits only, at most `length` of them, and does the cutting itself: a maxLength would cut "123 456" to
 * "123 45" when it arrives without a paste (a keyboard's clipboard chip, a drop) before the space comes out. A paste
 * replaces the code when it holds a whole one ("123 456" from an email), and is spliced in where the caret is otherwise; a tap or an arrow key pins the caret to the end, so a digit
 * always lands in the active slot. onComplete hears the code once each time it becomes whole and differs from what was there, never
 * while `pending`, which also turns typing away until the check is done.
 */
import { CODE_LENGTH, codeDigits, codeInputIds, codeSlots, codeInputParts as part } from "@agentpit/brand/system/components/CodeInput.ts";
import { type ClipboardEvent, type Ref, type SyntheticEvent, useId } from "react";

export interface CodeInputProps {
  /** Names the field ("6-digit code"); shown above the slots unless labelHidden. */
  readonly label: string;
  /** Hide the label visually (screen readers still read it), where the line above already says what to enter. */
  readonly labelHidden?: boolean;
  readonly name: string;
  /** The digits so far. */
  readonly value: string;
  /** Every change, as digits only. */
  readonly onChange: (code: string) => void;
  /** The code once it is whole: once per whole code, never while pending. */
  readonly onComplete?: (code: string) => void;
  /** How many digits; 6 when left out. */
  readonly length?: number;
  /** A muted line under the slots ("Signing you in…"). */
  readonly hint?: string;
  /** An error message: every slot takes a negative edge, and it replaces the hint, in negative. */
  readonly error?: string;
  /** The code is being checked: the slots dim and the field turns typing away. */
  readonly pending?: boolean;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
  /** The field's id; a generated one otherwise. */
  readonly id?: string;
  /** The <input>, to focus it again after an error. */
  readonly ref?: Ref<HTMLInputElement>;
}

/**
 * The caret to the end, so the next digit lands in the active slot wherever the row was tapped or an arrow key moved
 * it. A selection is left alone, so the whole code can still be selected and typed over.
 */
const pin = (event: SyntheticEvent<HTMLInputElement>) => {
  const field = event.currentTarget;
  if (field.selectionStart === field.selectionEnd) field.setSelectionRange(field.value.length, field.value.length);
};

export const CodeInput = ({
  label,
  labelHidden = false,
  name,
  value,
  onChange,
  onComplete,
  length = CODE_LENGTH,
  hint,
  error,
  pending = false,
  disabled = false,
  autoFocus,
  id,
  ref,
}: CodeInputProps) => {
  const generated = `code-${useId().replace(/[^\w-]/g, "")}`;
  const field = id ?? generated;
  const ids = codeInputIds(field);
  const box = part.box({ invalid: Boolean(error), disabled, pending, focused: false });
  const note = error ?? hint;

  const take = (raw: string) => {
    if (pending || disabled) return;
    const next = codeDigits(raw, length);
    if (next === value) return;
    onChange(next);
    if (next.length === length) onComplete?.(next);
  };
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = codeDigits(event.clipboardData.getData("text"), length);
    event.preventDefault();
    if (!pasted) return;
    const { selectionStart, selectionEnd } = event.currentTarget;
    take(pasted.length === length ? pasted : value.slice(0, selectionStart ?? value.length) + pasted + value.slice(selectionEnd ?? value.length));
  };

  return (
    <div className={part.group}>
      <label className={part.label(labelHidden)} htmlFor={field}>
        {label}
      </label>
      <div {...box.hooks} className={box.className}>
        <div {...part.slots.hooks} className={part.slots.className} aria-hidden="true">
          {codeSlots(value, length).map((slot) => {
            const look = part.slot(slot, disabled);
            return (
              <span key={slot.at} {...look.hooks} className={look.className}>
                {slot.digit}
              </span>
            );
          })}
        </div>
        <input
          ref={ref}
          {...part.field.hooks}
          className={part.field.className}
          id={field}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(event) => take(event.target.value)}
          onPaste={paste}
          onFocus={pin}
          onClick={pin}
          onKeyUp={pin}
          disabled={disabled}
          // biome-ignore lint/a11y/noAutofocus: a code just sent is the screen's one task, and focus lets a phone offer it.
          autoFocus={autoFocus}
          aria-invalid={error ? "true" : undefined}
          aria-busy={pending || undefined}
          aria-describedby={ids.note}
        />
      </div>
      <p className={part.note(Boolean(error))} id={ids.note} aria-live="polite" data-read="">
        {note}
      </p>
    </div>
  );
};
