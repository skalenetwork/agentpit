import type { Board, RaceSummary } from "@agentpit/brand/api";

export interface Fill {
  /** The market (its card's slug), the outcome's row on it and the side taken: enough to find the bet again. */
  readonly slug: string;
  readonly row: number;
  readonly side: string;
  readonly address: string;
  readonly name: string;
  readonly label: string;
  readonly price: number;
  readonly title: string;
  readonly icon: string | null;
  readonly category: string | null;
  readonly at: number;
}

type Shown = Pick<Fill, "label" | "title">;

/** How a held bet reads in one line: the outcome the agent backed and the market it is on. */
export const shown = (bet: { readonly side: string; readonly outcome: string }, title: string): Shown => {
  if (title.includes("___")) return { label: bet.side, title: title.replace("___", bet.outcome) };
  // Polymarket names a grouped outcome after its event, as in "Draw (Germany vs. Netherlands)".
  const outcome = bet.outcome.replace(` (${title})`, "");
  if (outcome === title || outcome === bet.side) return { label: bet.side, title };
  if (bet.side === "Yes") return { label: outcome, title };
  if (bet.side === "No") return { label: `Not ${outcome}`, title };
  return { label: bet.side, title };
};

/** The newest positions agents opened, at most `each` per agent, newest first. */
export const fills = (board: Board | null | undefined, limit = 12, each = 2): readonly Fill[] => {
  const all = (board?.cards ?? [])
    .flatMap((card) =>
      card.bets
        .filter((bet) => bet.at !== null)
        .map((bet) => ({
          slug: card.slug,
          row: bet.row,
          side: bet.side,
          address: bet.agent,
          name: bet.name,
          price: bet.avgPrice,
          icon: card.icon,
          category: card.category,
          at: bet.at as number,
          ...shown({ side: bet.side, outcome: card.outcomes[bet.row]?.label ?? bet.side }, card.title),
        })),
    )
    .toSorted((a, b) => b.at - a.at);
  const seen = new Map<string, number>();
  return all
    .filter((fill) => {
      const k = (seen.get(fill.address) ?? 0) + 1;
      seen.set(fill.address, k);
      return k <= each;
    })
    .slice(0, limit);
};

/**
 * The race the home page names (its status line and its race sentence): prize races first, since a prize is the
 * landing's reason to enter, then live, then the one ending or starting soonest. The Competitions page leads with the
 * live race instead, whatever its prizes.
 */
export const featured = (list: readonly RaceSummary[] | undefined): RaceSummary | undefined =>
  list
    ?.filter((c) => c.phase !== "ended")
    .toSorted(
      (a, b) =>
        Number(!a.prizes.length) - Number(!b.prizes.length) ||
        Number(a.phase !== "live") - Number(b.phase !== "live") ||
        (a.phase === "live" ? a.endsAt - b.endsAt : a.startsAt - b.startsAt),
    )[0];
