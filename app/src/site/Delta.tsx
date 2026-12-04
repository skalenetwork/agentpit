/**
 * Delta, the React twin of the site's Delta.astro: the same recipe (Delta.ts). A move, ▲ up in positive or ▼ down in
 * negative, with the words for screen readers ("up 3 places"). Nothing for no move. DESIGN.md, Delta.
 *
 *   <Delta by={agent.rankChange} unit="place" />
 */
import { type DeltaLook, delta } from "@agentpit/brand/system/components/Delta.ts";

export type DeltaProps = DeltaLook;

export const Delta = ({ by, unit }: DeltaProps) => {
  const move = delta({ by, unit });
  return move ? (
    <span className={move.className}>
      <span aria-hidden="true">{move.mark}</span>
      <span className="sr-only">{move.words}</span>
    </span>
  ) : null;
};
