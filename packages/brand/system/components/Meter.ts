/**
 * Meter's recipe: the classes and hooks of a Meter's parts and the share maths, shared by the site's Meter.astro and the
 * console's Meter.tsx, so the two never drift (DESIGN.md, Meter). The look the classes cannot say (the parts' gaps, the
 * gold and partner fills, the hover) is Meter.css, keyed on Meter's own hooks (data-meter-*).
 */

/** A partner's own fill (theme.css, partners), for a part that is that partner: an app's share of Runs on. */
export type MeterPartner =
  | "brand-claude"
  | "brand-chatgpt"
  | "brand-clawbits"
  | "brand-codex"
  | "brand-openclaw"
  | "brand-poke"
  | "brand-gemini"
  | "brand-vscode"
  | "brand-meta"
  | "brand-hermes";
export type MeterTone = "ink" | "muted" | "accent" | "positive" | "negative" | "amber" | "gold" | "orange" | "violet" | "pink" | "teal" | MeterPartner;

export interface MeterPart {
  /** The part's name, the legend's key ("Won"). */
  readonly label: string;
  /** Its amount; the bar shows value / the sum of every part's value. Zero or less draws nothing (the legend keeps the row). */
  readonly value: number;
  /**
   * Its meaning: ink and muted for plain states, positive and negative for outcomes, a palette hue for a category, or a
   * partner's own fill for a part that is that partner (ink for one whose mark is black).
   */
  readonly tone: MeterTone;
  /** The legend's value text (defaults to the value, as written). */
  readonly text?: string;
  /**
   * A picture in the legend, after the dot: a 24px tile (an app's logo). null draws the empty tile, an edge round a
   * muted app glyph. When any part has one, every row keeps the tile, so the labels share one edge.
   */
  readonly image?: string | null;
  /** The image is a logo mark, not an app icon: it sits on a white app tile (Avatar kind="mark"). */
  readonly mark?: boolean;
  /** The id of the control the legend row stands for (a Tabs radio: "Open" → the bets list's Open tab): the row becomes its label, so a click there opens it. */
  readonly for?: string;
}

// Gold and the partner tones have no class: Meter.css's [data-meter-tone] gives them their fill.
const fills = {
  ink: "fill-ink",
  muted: "fill-muted",
  accent: "fill-accent",
  positive: "fill-positive",
  negative: "fill-negative",
  amber: "fill-amber",
  gold: "",
  "brand-claude": "",
  "brand-chatgpt": "",
  "brand-clawbits": "",
  "brand-codex": "",
  "brand-openclaw": "",
  "brand-poke": "",
  "brand-gemini": "",
  "brand-vscode": "",
  "brand-meta": "",
  "brand-hermes": "",
  orange: "fill-orange",
  violet: "fill-violet",
  pink: "fill-pink",
  teal: "fill-teal",
} as const satisfies Record<MeterTone, string>;
const bars = {
  ink: "bg-ink",
  muted: "bg-muted",
  accent: "bg-accent",
  positive: "bg-positive",
  negative: "bg-negative",
  amber: "bg-amber",
  gold: "",
  "brand-claude": "",
  "brand-chatgpt": "",
  "brand-clawbits": "",
  "brand-codex": "",
  "brand-openclaw": "",
  "brand-poke": "",
  "brand-gemini": "",
  "brand-vscode": "",
  "brand-meta": "",
  "brand-hermes": "",
  orange: "bg-orange",
  violet: "bg-violet",
  pink: "bg-pink",
  teal: "bg-teal",
} as const satisfies Record<MeterTone, string>;

const join = (...parts: (string | false)[]) => parts.filter(Boolean).join(" ");

/** The share done, 0 to 1 (clamped; anything not a number is 0). */
export const meterShare = (value: number | undefined) => Math.min(1, Math.max(0, Number.isFinite(value) ? (value ?? 0) : 0));

/** Steps: how many equal segments (0 for an exact bar) and how many of them the share fills, to the nearest whole one. */
export const meterSteps = (share: number, segments: number | undefined) => {
  const count = segments ? Math.max(1, Math.round(segments)) : 0;
  return { count, filled: Math.round(share * count) };
};

/**
 * Parts: each shown part's share of the total, floored at 2% (so a sliver stays visible) and scaled back to 100, as
 * an x and a width in percent to 3 decimals; part is its index in parts, which its legend row shares. pictured: some
 * part has an image, so every legend row keeps the tile.
 */
export const meterParts = (parts: readonly MeterPart[]) => {
  const pictured = parts.some((p) => p.image !== undefined);
  const shown = parts.filter((p) => Number.isFinite(p.value) && p.value > 0);
  const total = shown.reduce((sum, p) => sum + p.value, 0);
  const floored = shown.map((p) => Math.max(2, (100 * p.value) / (total || 1)));
  const scale = 100 / (floored.reduce((sum, w) => sum + w, 0) || 1);
  let at = 0;
  const capsules = shown.map((p, i) => {
    const width = (floored[i] ?? 0) * scale;
    const capsule = { tone: p.tone, x: at.toFixed(3), width: width.toFixed(3), part: parts.indexOf(p) };
    at += width;
    return capsule;
  });
  return { pictured, total, capsules };
};

/**
 * Every part, by kind. parts: the root (data-meter-parts), the 16px bar, each capsule's box (data-meter-seg) and its
 * rect (data-meter-tone, data-meter-part: the hover pairs it with its legend row), the empty track; the legend, each
 * row (data-meter-part), its label (a row with for) or plain line, the 8px dot centred in a 16px slot (a dense Row's
 * glyph width, so a legend's labels and a Row's under it share one edge), the empty tile and its glyph, the label and
 * the value. steps: the track and each segment. exact: the 4px track, its line and the fill.
 */
export const meterLook = {
  parts: { className: "flex w-full flex-col gap-3", hooks: { "data-meter-parts": "" } },
  bar: "block h-4 w-full",
  seg: { "data-meter-seg": "" },
  capsule: (tone: MeterTone, part: number) => ({ className: fills[tone], hooks: { "data-meter-tone": tone, "data-meter-part": String(part) } }),
  empty: "fill-line",
  legend: "divide-y divide-line",
  row: (part: number) => ({ className: "relative flex min-h-field", hooks: { "data-meter-part": String(part) } }),
  label: "flex min-w-0 flex-1 cursor-pointer items-center gap-3",
  line: "flex min-w-0 flex-1 items-center gap-3",
  slot: "flex size-4 shrink-0 items-center justify-center",
  dot: (tone: MeterTone) => ({ className: join("size-2 rounded-full", bars[tone]), hooks: { "data-meter-tone": tone } }),
  tile: "grid size-6 shrink-0 place-items-center rounded-tile border border-line text-muted",
  glyph: "size-3",
  name: "min-w-0 flex-1 truncate text-label text-muted",
  amount: "shrink-0 text-right text-label tabular-nums text-ink",
  steps: "flex w-full gap-1",
  step: (on: boolean, tone: MeterTone) => ({ className: join("h-1 flex-1 rounded-full", on ? bars[tone] : "bg-line"), hooks: { "data-meter-tone": on ? tone : undefined } }),
  exact: "block h-1 w-full overflow-hidden rounded-full",
  track: "fill-line",
  fill: (tone: MeterTone) => ({ className: fills[tone], hooks: { "data-meter-tone": tone } }),
} as const;

/** The exact fill's width: the share in percent, to 2 decimals. */
export const meterWidth = (share: number) => `${(share * 100).toFixed(2)}%`;
