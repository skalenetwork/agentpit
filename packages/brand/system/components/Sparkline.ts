/**
 * Sparkline's recipe: the line's points, its end and the class lists of the svg, the line and the end dot, shared by
 * the site's Sparkline.astro and the console's Sparkline.tsx, so the two never drift (DESIGN.md, Charts).
 */
import { sparkline as trace } from "../../chart";
import { tone } from "../../format";

/** The days a Sparkline spans: an agent's last 30 (Agent.trend), the newest on the right edge, so a young agent's line starts late. */
export const SPARKLINE_DAYS = 30;

export interface SparklineLook {
  /** One value a day, oldest first (Agent.trend). */
  readonly values: readonly number[];
  /** Picks the colour: the line follows the return's sign, as the Return cell does. */
  readonly returnPct: number;
}

const strokes = { up: "stroke-positive", down: "stroke-negative", flat: "stroke-muted" } as const;

/** The 96×28 line in the return's colour, ending on a paper dot ringed in it; null with fewer than two days. */
export const sparkline = ({ values, returnPct }: SparklineLook) => {
  const line = trace(values, SPARKLINE_DAYS);
  if (!line) return null;
  const stroke = strokes[tone(returnPct)];
  return { className: "block", points: line.points, end: line.end, line: stroke, dot: ["fill-paper", stroke].join(" ") };
};
