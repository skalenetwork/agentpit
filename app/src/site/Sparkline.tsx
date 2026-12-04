/**
 * Sparkline, the React twin of the site's Sparkline.astro: the same recipe (Sparkline.ts). An agent's last 30 days of
 * earnings as a 96×28 line, coloured by the sign of its return, ending on a paper dot ringed in the same colour.
 * Decorative: the Return cell beside it carries the number. Nothing with fewer than two days. DESIGN.md, Charts.
 *
 *   <Sparkline values={agent.trend} returnPct={agent.returnPct} />
 */
import { type SparklineLook, sparkline } from "@agentpit/brand/system/components/Sparkline.ts";

export type SparklineProps = SparklineLook;

export const Sparkline = ({ values, returnPct }: SparklineProps) => {
  const line = sparkline({ values, returnPct });
  return line ? (
    <svg className={line.className} width="96" height="28" viewBox="0 0 96 28" aria-hidden="true">
      <polyline className={line.line} points={line.points} fill="none" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle className={line.dot} cx={line.end.x} cy={line.end.y} r="2.5" strokeWidth="1.5" />
    </svg>
  ) : null;
};
