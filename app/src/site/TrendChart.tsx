/**
 * TrendChart, the React twin of the site's TrendChart.astro: the same recipe (TrendChart.ts, its geometry in chart.ts)
 * and sheet (TrendChart.css), so a chart looks and hovers the same in the console. One series over time under a Card's
 * figure: a 2px line over an area fading from the series' tint; signed money splits at a solid zero rule; an optional
 * dashed reference labelled on a paper halo; an end dot on a tint halo that dips while live; the days under it. With
 * tips, hovering marks the nearest point and shows its tooltip (CSS only: a column per point). 144px tall, 176px from
 * sm, growing to fill a stretched Card. Fewer than two points draw nothing. DESIGN.md, Charts.
 *
 *   const earned = earnedTrend(profile); // @agentpit/brand/figures
 *   <TrendChart tone="signed" points={earned.points} reference={earned.reference} axis={earned.axis} tips={earned.tips} label={earned.label} live />
 *
 * id is optional here: left out, the chart takes its own (useId), which prefixes its gradient and clip ids.
 */
import { type TrendPoint, type TrendReference, type TrendTone, trendChart, trendIds } from "@agentpit/brand/system/components/TrendChart.ts";
import { useId } from "react";
import { Sheet } from "../system/Sheet";

export interface TrendChartProps {
  /** The series, oldest first: `at` is any increasing number (a timestamp), `value` what is plotted. */
  readonly points: readonly TrendPoint[];
  /** The chart in words, for screen readers ("Earned from $0 on Nov 16 to +$16,407 now"). */
  readonly label: string;
  /** Unique on the page: it prefixes the clip and gradient ids. Left out, the chart makes its own. */
  readonly id?: string;
  /** signed: money, zero always in range. ink: a neutral single series (a price). A palette hue: a category or a ranked agent. */
  readonly tone: TrendTone;
  /** A dashed muted guide from `at` to the right edge, with its label: at the series' value then, or at `value`, which the plot then spans. */
  readonly reference?: TrendReference;
  /** The end dot's halo dips in opacity on the live rhythm (motion-safe only). */
  readonly live?: boolean;
  /** The least value range the plot spans, so a move of cents never fills the height. */
  readonly floor?: number;
  /** Labels spread evenly under the plot: the first day, the days between, "Now". */
  readonly axis?: readonly string[];
  /** One tooltip per point, oldest first ("Nov 21 · +$43,374"): hovering then marks the nearest point and shows its tooltip. */
  readonly tips?: readonly string[];
}

export const TrendChart = ({ points, label, id, tone, reference, live = false, floor = 0, axis = [], tips }: TrendChartProps) => {
  // Only useId's word characters: its punctuation would break url(#…).
  const own = `trend${useId().replace(/[^\w-]/g, "")}`;
  const c = trendChart({ points, tone, reference, live, floor, tips });
  const ids = trendIds(id ?? own);
  if (!c.drawn) return null;
  const { ref, end } = c;
  return (
    <div className={c.className}>
      <div {...c.plotBox.hooks} className={c.plotBox.className} role="img" aria-label={label}>
        <svg className={c.svg} aria-hidden="true">
          {c.signed && <line x1="0" x2="100%" y1={`${c.zero / 10}%`} y2={`${c.zero / 10}%`} className={c.zeroRule} strokeWidth="1" />}
          {/* biome-ignore lint/a11y/noSvgWithoutTitle: inside the hidden svg; the plot's role="img" carries the words. */}
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" width="100%" height="100%" overflow="visible">
            <defs>
              <linearGradient id={ids.fade} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="currentColor" className={c.fade} />
                <stop offset="1" stopColor="currentColor" stopOpacity="0" className={c.fade} />
              </linearGradient>
              <clipPath id={ids.up}>
                <rect x="-50" y="-200" width="1100" height={c.zero + 200} />
              </clipPath>
              <clipPath id={ids.down}>
                <rect x="-50" y={c.zero} width="1100" height={1200 - c.zero} />
              </clipPath>
            </defs>
            {!c.flat && c.side !== "down" && <path d={c.area} fill={`url(#${ids.fade})`} clipPath={`url(#${ids.up})`} />}
            {c.side !== null && c.side !== "up" && <path d={c.area} className={c.below} clipPath={`url(#${ids.down})`} />}
            {c.lines.map((l) => (
              <path
                key={l.className}
                d={c.line}
                className={l.className}
                fill="none"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                clipPath={l.clip ? `url(#${ids[l.clip]})` : undefined}
              />
            ))}
          </svg>
          {ref && (
            <>
              <line x1={`${ref.x}%`} x2="100%" y1={`${ref.y}%`} y2={`${ref.y}%`} className={c.refLine} strokeWidth="1" strokeDasharray="3 3" />
              <text
                x={ref.left ? `${ref.x}%` : "100%"}
                y={`${ref.labelY}%`}
                dy="-8"
                textAnchor={ref.left ? "start" : "end"}
                {...c.ring}
                className={c.refLabel}
                strokeWidth="4"
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                {ref.label}
              </text>
            </>
          )}
          {end && (
            <>
              <circle {...c.halo.hooks} cx="100%" cy={`${end.y / 10}%`} r="8" className={c.halo.className} />
              <circle cx="100%" cy={`${end.y / 10}%`} r="3.5" {...c.ring} className={c.dot} strokeWidth="2" paintOrder="stroke" />
            </>
          )}
        </svg>
        {c.hits.length > 0 && (
          <div className={c.columns}>
            {c.hits.map((h, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: one column per point, in the series' fixed order.
              <span key={i} {...h.hooks} className={h.className}>
                <svg {...h.mark.hooks} className={h.mark.className} aria-hidden="true">
                  <line x1={`${h.cx}%`} x2={`${h.cx}%`} y1="0" y2="100%" className={h.guide} strokeWidth="1" />
                  <circle cx={`${h.cx}%`} cy={`${h.cy}%`} r="8" className={h.halo} />
                  <circle cx={`${h.cx}%`} cy={`${h.cy}%`} r="3.5" {...c.ring} className={h.dot} strokeWidth="2" paintOrder="stroke" />
                </svg>
                {h.tip && (
                  <Sheet kind="tooltip" above align={h.align}>
                    {h.tip}
                  </Sheet>
                )}
              </span>
            ))}
          </div>
        )}
      </div>
      {axis.length > 0 && (
        <p className={c.axis} aria-hidden="true">
          {axis.map((a, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the labels keep their order, and two may read the same.
            <span key={i}>{a}</span>
          ))}
        </p>
      )}
    </div>
  );
};
