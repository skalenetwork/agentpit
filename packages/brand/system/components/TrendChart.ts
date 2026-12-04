/**
 * TrendChart's recipe: the geometry (chart.ts, trendPlot) and the classes and hooks a TrendChart of these props carries,
 * shared by the site's TrendChart.astro and the console's TrendChart.tsx, so the two never drift (DESIGN.md, Charts).
 * The look the classes cannot say is TrendChart.css, keyed on TrendChart's own hooks (data-trend-chart-*).
 */
import { type TrendPoint, type TrendReference, trendPlot } from "../../chart";

export type { TrendPoint, TrendReference };

/**
 * signed: money, positive above zero and negative below, zero always in range. ink: a neutral single series (a price).
 * A palette hue: the series of a category or a ranked agent (DESIGN.md, Charts: accent, violet, pink, orange, teal).
 */
export type TrendTone = "signed" | "ink" | "accent" | "amber" | "orange" | "violet" | "pink" | "teal";
export type TrendHue = Exclude<TrendTone, "signed">;

export interface TrendChartLook {
  /** The series, oldest first. */
  readonly points: readonly TrendPoint[];
  readonly tone: TrendTone;
  /** A dashed muted guide from `at` to the right edge, with its label (dropped when outside the series). */
  readonly reference?: TrendReference;
  /** The end dot's halo dips in opacity on the live rhythm (motion-safe only). */
  readonly live?: boolean;
  /** The least value range the plot spans. */
  readonly floor?: number;
  /** One tooltip per point, oldest first: hovering then marks the nearest point and shows its tooltip. */
  readonly tips?: readonly string[];
}

// Whole classes per tone, so Tailwind and the class gate see each one.
const strokes = {
  ink: "stroke-ink",
  accent: "stroke-accent",
  amber: "stroke-amber",
  orange: "stroke-orange",
  violet: "stroke-violet",
  pink: "stroke-pink",
  teal: "stroke-teal",
} as const satisfies Record<TrendHue, string>;
const tints = {
  ink: "text-line",
  accent: "text-accent-tint",
  amber: "text-amber-tint",
  orange: "text-orange-tint",
  violet: "text-violet-tint",
  pink: "text-pink-tint",
  teal: "text-teal-tint",
} as const satisfies Record<TrendHue, string>;
const dots = {
  ink: "fill-ink",
  accent: "fill-accent",
  amber: "fill-amber",
  orange: "fill-orange",
  violet: "fill-violet",
  pink: "fill-pink",
  teal: "fill-teal",
  up: "fill-positive",
  down: "fill-negative",
  flat: "fill-muted",
} as const;
const halos = {
  ink: "fill-line",
  accent: "fill-accent-tint",
  amber: "fill-amber-tint",
  orange: "fill-orange-tint",
  violet: "fill-violet-tint",
  pink: "fill-pink-tint",
  teal: "fill-teal-tint",
  up: "fill-positive-tint",
  down: "fill-negative-tint",
  flat: "fill-line",
} as const;

/**
 * The geometry and every class and hook: the chart (className) holds the plot (role img, data-trend-chart: its height
 * in TrendChart.css) over the axis. In the plot's svg: the zero rule (signed), the fading area (its gradient's stops take
 * fade), the negative tint below zero, the line (lines: a 2px stroke with round joins and caps that keeps its width as
 * the box stretches), the reference (a dashed guide and its label on a paper halo), the end's halo and dot. Then, with tips, one hover
 * column per point (hits), each holding its mark (a guide and the point's halo and dot) and its tooltip.
 */
export const trendChart = ({ points, tone, reference, live = false, floor = 0, tips }: TrendChartLook) => {
  const signed = tone === "signed";
  const plot = trendPlot({ points, signed, reference, floor });
  const endKey = tone === "signed" ? plot.sign : tone;
  // The line, drawn once per colour: one hue; or signed money in positive above zero and negative below, each clipped
  // at zero when the series crosses it (clip names the clip's id, trendIds); or muted when it never left zero.
  const lines: readonly { readonly className: string; readonly clip?: "up" | "down" }[] =
    tone !== "signed"
      ? [{ className: strokes[tone] }]
      : plot.flat
        ? [{ className: "stroke-muted" }]
        : [
            ...(plot.side !== "down" ? [{ className: "stroke-positive", clip: plot.side === "both" ? ("up" as const) : undefined }] : []),
            ...(plot.side !== "up" ? [{ className: "stroke-negative", clip: plot.side === "both" ? ("down" as const) : undefined }] : []),
          ];
  return {
    ...plot,
    signed,
    /** Fewer than two points draw nothing: the Card's figure stands alone. */
    drawn: plot.plotted.length > 1,
    className: "flex grow flex-col gap-2",
    plotBox: { className: "relative grow", hooks: { "data-trend-chart": "" } },
    svg: "absolute inset-0 size-full overflow-visible",
    zeroRule: "stroke-line",
    fade: tone === "signed" ? "text-positive-tint" : tints[tone],
    below: "fill-negative-tint",
    lines,
    refLine: "stroke-muted",
    refLabel: "text-fine tabular-nums fill-muted",
    halo: { className: halos[endKey], hooks: { "data-trend-chart-halo": live ? "live" : undefined } },
    /** On every dot and the reference's label: the ring that parts it from the line, paper, or the surface in a dialog (TrendChart.css). */
    ring: { "data-trend-chart-ring": "" },
    dot: dots[endKey],
    columns: "absolute inset-0 flex",
    hits: tips
      ? plot.columns.map((column, i) => {
          const key = tone === "signed" ? column.sign : tone;
          return {
            ...column,
            tip: tips[i] ?? "",
            className: "relative h-full",
            hooks: { "data-trend-chart-hit": "", "data-trend-chart-edge": column.edge ? "" : undefined },
            mark: { className: "absolute inset-0 size-full overflow-visible", hooks: { "data-trend-chart-mark": "" } },
            guide: "stroke-line",
            halo: halos[key],
            dot: dots[key],
          };
        })
      : [],
    axis: "flex justify-between gap-2 text-fine tabular-nums text-muted",
  };
};

/** A gradient or clip id from a chart's id, unique on the page: `${id}-fade`, `${id}-up`, `${id}-down`. */
export const trendIds = (id: string) => ({ fade: `${id}-fade`, up: `${id}-up`, down: `${id}-down` });
