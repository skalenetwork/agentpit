/**
 * Badge, the React twin of the site's Badge.astro: the same recipe (Badge.ts) and sheet (Badge.css), so it looks the
 * same. A short status, outcome, rank or count beside content; the word is always there, colour never the only signal.
 * A rank at lg or xl with no children is a coin, a podium's place. Never restyle it from outside: add a tone to the
 * recipe. DESIGN.md, Badge.
 *
 *   <Badge tone="live">Live</Badge>
 *   <Badge tone="accent">Yes</Badge>
 *   <Badge rank={1} />
 *   <Badge rank={1} size="xl" />
 */
import { type BadgeSize, type BadgeTone, badge } from "@agentpit/brand/system/components/Badge.ts";
import type { ReactNode } from "react";

type Kind = { readonly tone: BadgeTone; readonly rank?: never } | { readonly rank: number; readonly tone?: never };
export type BadgeProps = Kind & {
  /** A leading dot in the badge's colour. Always on for live. */
  readonly dot?: boolean;
  /** sm (the default): 20px, fine type. lg: a 24px pill, or a 28px coin for a bare rank. xl: a 40px coin, ranks only. */
  readonly size?: BadgeSize;
  /** The words; a rank without them shows "#n" (a coin at lg and xl). */
  readonly children?: ReactNode;
};

export const Badge = ({ tone, rank, dot, size, children }: BadgeProps) => {
  const look = badge({ tone, rank, dot, size, empty: children === undefined || children === null || children === false });
  if (look.coin)
    return (
      <span {...look.hooks} className={look.className}>
        <span>
          <span className={look.sr}>#</span>
          {rank}
        </span>
      </span>
    );
  return (
    <span {...look.hooks} className={look.className}>
      {look.dot && <span {...look.dot.hooks} className={look.dot.className} aria-hidden="true" />}
      {look.label ?? children}
    </span>
  );
};
