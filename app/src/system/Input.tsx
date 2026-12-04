/**
 * Input, the React twin of the site's Input.astro: the same recipe (Input.ts) and sheet (Input.css), so it looks and
 * behaves the same. Text entry and copyable values (rename, API keys, agent prompts, addresses). A 40px tinted pill
 * (paper inside a Card) under a required visible label, which is how the field is identified; in a dialog or menu a
 * field keeps its hairline on a clear fill. DESIGN.md, Input.
 *
 *   <Input kind="text" label="Name" value={name} onChange={(event) => setName(event.target.value)} maxLength={15} error={fault} />
 *   <Input kind="copy" label="API key" value={key} mono onCopied={() => setCopied(true)} />
 *   <Input kind="block" label="Send to your agent" value={prompt} wrap />
 *
 * The copy kinds copy as the site's copy.js does: Copy shows only where a clipboard is there, says "Copied" for 1.5s
 * (its width easing to the new word, but not under reduced motion), marks the field or well data-copied meanwhile, and
 * selects the value when the copy fails. onCopied hears each copy. A text field passes every input attribute through
 * (value, onChange, ref, name, autoComplete…).
 */
import { type InputType, inputIds, inputParts as part } from "@agentpit/brand/system/components/Input.ts";
import { type ComponentProps, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";

type Base = {
  /** The visible label above the field (screen readers only on a search field with labelHidden). Required: it, not the hairline, identifies the field. */
  readonly label: string;
  /** A muted line under the field at the reading weight, linked by aria-describedby. */
  readonly hint?: string;
  /** The field's id; a generated one otherwise. Copy and block kinds put it on the group. */
  readonly id?: string;
};
/** Native input attributes pass through (value, onChange, ref, name, placeholder, required, autoComplete, maxLength…). */
type Native = Omit<ComponentProps<"input">, "className" | "style" | "id" | "type" | "aria-invalid" | "aria-describedby" | "children">;
type Text = Base &
  Native & {
    /** text: one of the seven single-line types; type="search" adds a leading ⌕. */
    readonly kind: "text";
    /** An error message: marks the field invalid (aria-invalid) and replaces the hint, in negative. */
    readonly error?: string;
  } & (
    | {
        readonly type: "search";
        /** Hide the label visually (screen readers still read it). Search only. */
        readonly labelHidden?: boolean;
      }
    | {
        readonly type?: Exclude<InputType, "search">;
        readonly labelHidden?: never;
      }
  );
type Copied = {
  readonly value: string;
  /** Each successful copy. */
  readonly onCopied?: () => void;
};
type Copy = Base &
  Copied & {
    /** copy: a read-only one-line value with a Copy button. */
    readonly kind: "copy";
    /** Keys, addresses and code: set in Geist Mono. */
    readonly mono?: boolean;
  };
type Block = Base &
  Copied & {
    /** block: multi-line code or a long prompt in a card-radius well, with Copy inside it at its top end. */
    readonly kind: "block";
    /** A prompt or a sentence, not code: wrap its long lines instead of scrolling them sideways. */
    readonly wrap?: boolean;
  };
export type InputProps = Text | Copy | Block;

/** How long "Copied" stays, and the width ease of the button between its two words: copy.js's own. */
const SHOWN = 1500;
const EASE = { duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)" } as const;

/** copy.js as a hook: the clipboard, the Copied word for 1.5s, its width ease, and the value selected on a failure. */
const useCopy = (text: string, onCopied?: () => void) => {
  const [copied, setCopied] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const value = useRef<HTMLParagraphElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const can = typeof navigator !== "undefined" && Boolean(navigator.clipboard);
  // The word changes at once, as copy.js writes it, so the button's width before and after can be measured and eased.
  const say = (next: boolean) => {
    const el = button.current;
    const was = el?.offsetWidth;
    flushSync(() => setCopied(next));
    if (el && was !== undefined && !matchMedia("(prefers-reduced-motion: reduce)").matches) el.animate({ width: [`${was}px`, `${el.offsetWidth}px`] }, EASE);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => {
        say(true);
        onCopied?.();
        clearTimeout(timer.current);
        timer.current = setTimeout(() => say(false), SHOWN);
      },
      () => {
        if (value.current) getSelection()?.selectAllChildren(value.current);
      },
    );
  return { copied, can, button, value, copy };
};

const CopyButton = ({ copy }: { readonly copy: ReturnType<typeof useCopy> }) => (
  <button ref={copy.button} {...part.button.hooks} className={part.button.className} type="button" aria-live="polite" onClick={copy.copy}>
    {copy.copied ? "Copied" : "Copy"}
  </button>
);

const CopyField = ({
  ids,
  described,
  value,
  mono,
  onCopied,
}: {
  readonly ids: ReturnType<typeof inputIds>;
  readonly described?: string;
  readonly value: string;
  readonly mono: boolean;
  readonly onCopied?: () => void;
}) => {
  const copy = useCopy(value, onCopied);
  return (
    // biome-ignore lint/a11y/useSemanticElements: the site's markup; a fieldset's min-content width would stop the value truncating.
    <div {...part.copy.hooks} className={part.copy.className} role="group" aria-labelledby={ids.label} aria-describedby={described} data-copied={copy.copied ? "" : undefined}>
      <p ref={copy.value} className={part.value(mono)}>
        {value}
      </p>
      <span className={part.holder} hidden={!copy.can}>
        <CopyButton copy={copy} />
      </span>
    </div>
  );
};

const CopyBlock = ({ value, wrap, onCopied }: { readonly value: string; readonly wrap: boolean; readonly onCopied?: () => void }) => {
  const copy = useCopy(value, onCopied);
  const code = part.code(wrap);
  return (
    <div {...part.well.hooks} className={part.well.className} data-copied={copy.copied ? "" : undefined}>
      <p ref={copy.value} {...code.hooks} className={code.className}>
        <code className={part.scroll(wrap)}>{value}</code>
      </p>
      <span {...part.wellCopy.hooks} className={part.wellCopy.className} hidden={!copy.can}>
        <CopyButton copy={copy} />
      </span>
    </div>
  );
};

export const Input = (props: InputProps) => {
  const generated = `input-${useId().replace(/[^\w-]/g, "")}`;
  const id = props.id ?? generated;
  const ids = inputIds(id);
  const error = props.kind === "text" ? props.error : undefined;
  const note = error ?? props.hint;
  const described = note ? ids.note : undefined;
  const hinted = part.hint(Boolean(error));
  // A block is a group named by its label; a copy field is one itself, and a text field's label is a <label>.
  const group = props.kind === "block" ? { role: "group", "aria-labelledby": ids.label, "aria-describedby": described } : {};
  return (
    <div className={part.group} id={props.kind === "text" ? undefined : props.id} {...group}>
      {props.kind === "text" ? (
        <TextField {...props} id={id} described={described} />
      ) : (
        <span className={part.caption} id={ids.label}>
          {props.label}
        </span>
      )}
      {props.kind === "copy" && <CopyField ids={ids} described={described} value={props.value} mono={props.mono === true} onCopied={props.onCopied} />}
      {props.kind === "block" && <CopyBlock value={props.value} wrap={props.wrap === true} onCopied={props.onCopied} />}
      {note && (
        <p {...hinted.hooks} className={hinted.className} id={described}>
          {note}
        </p>
      )}
    </div>
  );
};

const TextField = ({ kind: _kind, label, hint: _hint, error, type, id, labelHidden, described, ...native }: Text & { readonly id: string; readonly described?: string }) => {
  const search = type === "search";
  const field = part.field(search);
  return (
    <>
      <label className={part.label(search && labelHidden === true)} htmlFor={id}>
        {label}
      </label>
      <div className={part.box}>
        {search && (
          <span className={part.glyph} aria-hidden="true">
            ⌕
          </span>
        )}
        <input {...native} {...field.hooks} className={field.className} id={id} type={type ?? "text"} aria-invalid={error ? "true" : undefined} aria-describedby={described} />
      </div>
    </>
  );
};
