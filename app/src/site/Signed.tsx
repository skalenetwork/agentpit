/**
 * Signed, the React twin of the site's Signed.astro: the same recipe (Signed.ts). A signed number coloured by its sign,
 * a gain in positive, a loss in negative, flat in muted, in tabular figures with a written sign (+12.34%, −$56).
 * Dollars are coloured by the whole dollars they print. DESIGN.md, Signed.
 *
 *   <Signed value={agent.returnPct} format="pct" />
 *   <Signed value={agent.pnl} format="dollars" />
 */
import { type SignedLook, signed } from "@agentpit/brand/system/components/Signed.ts";

export type SignedProps = SignedLook;

export const Signed = ({ value, format }: SignedProps) => {
  const { className, text } = signed({ value, format });
  return <span className={className}>{text}</span>;
};
