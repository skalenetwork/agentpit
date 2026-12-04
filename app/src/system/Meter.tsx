/**
 * Meter, the React twin of the site's Meter.astro: the same recipe (Meter.ts) and sheet (Meter.css), so it looks and
 * behaves the same. How far along something is, or how a whole splits (the money split: cash, in open bets, waiting to
 * be paid); never a chart over time. exact: a 4px pill at the exact share. steps: the same track cut into equal
 * segments. parts: one 16px rounded bar split into parts with 3px gaps, each as wide as its share (at least 2%), with
 * an optional legend whose row washes and dims the other parts on hover; a row with for is that control's label (a
 * Tabs radio, id `<name>-<value>`). The wrapper sets the width. DESIGN.md, Meter.
 *
 *   <div className="w-full max-w-narrow"><Meter value={0.42} tone="ink" label="42% of the run gone" /></div>
 *   <div className="w-12"><Meter value={1 / 3} segments={3} tone="violet" label="1 of 3 markets" /></div>
 *   <Meter label="$100,000: $61,200 cash, …" legend parts={[{ label: "Cash", value: 61200, text: "$61,200", tone: "gold" }, …]} />
 */
import { meterLook as look, type MeterPart, type MeterTone, meterParts, meterShare, meterSteps, meterWidth } from "@agentpit/brand/system/components/Meter.ts";
import { AppWindow } from "lucide-react";
import { useId } from "react";
import { Avatar } from "./Avatar";

export type MeterProps = {
  /** What the meter says, for screen readers ("42% of the run gone", "25 bets: 9 open, 8 won…"). */
  readonly label: string;
} & (
  | {
      /** The share done, 0 to 1 (clamped). With segments, it fills the nearest whole segment. */
      readonly value: number;
      /** The fill, by meaning: ink for progress, muted for something waiting. Never gold or a partner fill: those are for parts. */
      readonly tone: MeterTone;
      /** Draw this many equal segments instead of one exact bar. */
      readonly segments?: number;
      readonly parts?: never;
      readonly legend?: never;
    }
  | {
      /** The whole, split: each part a capsule as wide as its share, at least 2% so a sliver still shows. Eight at most. */
      readonly parts: readonly MeterPart[];
      /** A dense list under the bar: a dot in the part's tone, the label, the value. */
      readonly legend?: boolean;
      readonly value?: never;
      readonly tone?: never;
      readonly segments?: never;
    }
);

/** One legend row's words: the dot, the picture (when any part has one), the label and the value. */
const Words = ({ part, pictured }: { readonly part: MeterPart; readonly pictured: boolean }) => {
  const dot = look.dot(part.tone);
  return (
    <>
      <span className={look.slot} aria-hidden="true">
        <span {...dot.hooks} className={dot.className} />
      </span>
      {pictured &&
        (part.image ? (
          <Avatar kind={part.mark ? "mark" : "tile"} src={part.image} size={6} />
        ) : (
          <span className={look.tile} aria-hidden="true">
            <AppWindow className={look.glyph} />
          </span>
        ))}
      <span className={look.name}>{part.label}</span>
      <span className={look.amount}>{part.text ?? String(part.value)}</span>
    </>
  );
};

export const Meter = (props: MeterProps) => {
  // Unique on the page, so two meters never share a clip: url(#…) takes no ":" or the other characters useId may give.
  const uid = `meter-${useId().replace(/[^\w-]/g, "")}`;
  const { label } = props;
  if (props.parts) {
    const { pictured, total, capsules } = meterParts(props.parts);
    return (
      <div {...look.parts.hooks} className={look.parts.className}>
        <svg className={look.bar} role="img" aria-label={label}>
          <clipPath id={`${uid}-bar`}>
            <rect width="100%" height="100%" rx="8" />
          </clipPath>
          <g clipPath={`url(#${uid}-bar)`}>
            {total > 0 ? (
              capsules.map((c) => {
                const capsule = look.capsule(c.tone, c.part);
                return (
                  // biome-ignore lint/a11y/noSvgWithoutTitle: a part's box inside the bar, whose role="img" and label name the whole.
                  <svg key={c.part} x={`${c.x}%`} width={`${c.width}%`} height="100%" overflow="visible" {...look.seg}>
                    <rect height="100%" rx="3" className={capsule.className} {...capsule.hooks} />
                  </svg>
                );
              })
            ) : (
              <rect width="100%" height="100%" className={look.empty} />
            )}
          </g>
        </svg>
        {props.legend && (
          <ul className={look.legend}>
            {props.parts.map((part, i) => {
              const row = look.row(i);
              return (
                <li key={part.label} {...row.hooks} className={row.className}>
                  {part.for ? (
                    <label className={look.label} htmlFor={part.for}>
                      <Words part={part} pictured={pictured} />
                    </label>
                  ) : (
                    <span className={look.line}>
                      <Words part={part} pictured={pictured} />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }
  const share = meterShare(props.value);
  const { count, filled } = meterSteps(share, props.segments);
  const tone = props.tone ?? "ink";
  if (count)
    return (
      <span className={look.steps} role="img" aria-label={label}>
        {Array.from({ length: count }, (_, i) => {
          const step = look.step(i < filled, tone);
          // biome-ignore lint/suspicious/noArrayIndexKey: the segments are equal and never reorder.
          return <span key={i} {...step.hooks} className={step.className} />;
        })}
      </span>
    );
  const fill = look.fill(tone);
  return (
    <svg className={look.exact} role="img" aria-label={label}>
      <rect className={look.track} width="100%" height="100%" rx="2" />
      <rect className={fill.className} width={meterWidth(share)} height="100%" rx="2" {...fill.hooks} />
    </svg>
  );
};
