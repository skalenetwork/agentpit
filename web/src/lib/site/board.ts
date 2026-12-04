/**
 * The Leaderboard's hooks (/agents), derived from the board alone (GET /leaderboard): each agent's change since the
 * last UTC close, its run of rising closes, today's movers, the best day, the one tag a table row carries, the leader's
 * lead, and where its long table is cut (cutRows). Nothing here is invented: every number is read or subtracted from an
 * entry. No class names here (Tailwind and the class gate never read this file). Pure, so its tests run it under plain
 * bun (board.test.ts).
 */
import type { Agent } from "../api";
import { counted } from "../leaderboard";

type Ranked = Agent & { readonly rank: number };

/** What a tag means, which picks its Badge tone on the page: new (pink, people), streak (orange, heat), busy (teal, trading). Climb-only: no tag for the bottom. */
export type TagKind = "new" | "streak" | "busy";

/** Earned now minus earned at the last UTC close (the trend's next-to-last value); null before a second close. */
export const dayChange = (a: Pick<Agent, "pnl" | "trend">): number | null => (a.trend.length < 2 ? null : a.pnl - (a.trend.at(-2) ?? 0));

/**
 * How many closes in a row ended higher than the one before, counting back from now, in whole dollars (a day without
 * a valuation repeats the one before, so it ends a run). 3 reads "up 3 days in a row".
 */
export const streak = (trend: readonly number[]): number => {
  let n = 0;
  for (let i = trend.length - 1; i > 0 && Math.round(trend[i] ?? 0) > Math.round(trend[i - 1] ?? 0); i--) n++;
  return n;
};

/** Today's movers by places since the last UTC close: the biggest climbs (ties by place), then the one biggest fall. */
export const movers = <A extends Ranked>(ranked: readonly A[], climbs = 3): { readonly up: readonly A[]; readonly down: A | undefined } => ({
  up: ranked
    .filter((a) => (a.rankChange ?? 0) > 0)
    .toSorted((a, b) => (b.rankChange ?? 0) - (a.rankChange ?? 0) || a.rank - b.rank)
    .slice(0, climbs),
  down: ranked.filter((a) => (a.rankChange ?? 0) < 0).toSorted((a, b) => (a.rankChange ?? 0) - (b.rankChange ?? 0) || a.rank - b.rank)[0],
});

/** The longest runs of rising closes (two or more), longest first, then the bigger day, then the better place. */
export const streaks = <A extends Ranked>(ranked: readonly A[], n = 3): readonly { readonly agent: A; readonly days: number }[] =>
  ranked
    .map((agent) => ({ agent, days: streak(agent.trend), day: dayChange(agent) ?? 0 }))
    .filter((s) => s.days >= 2)
    .toSorted((a, b) => b.days - a.days || b.day - a.day || a.agent.rank - b.agent.rank)
    .slice(0, n)
    .map(({ agent, days }) => ({ agent, days }));

/** The ranked agent that earned the most since the last close, when anyone earned anything. */
export const bestDay = <A extends Ranked>(ranked: readonly A[]): { readonly agent: A; readonly change: number } | undefined => {
  let best: { agent: A; change: number } | undefined;
  for (const agent of ranked) {
    const change = dayChange(agent);
    if (change !== null && Math.round(change) > 0 && (!best || change > best.change)) best = { agent, change };
  }
  return best;
};

/**
 * The one tag a row of the Leaderboard's table carries (AgentCell's tag), most telling first: newly ranked since the
 * last close, three or more rising closes, or the most trades today. Climb-only: the bottom of the board gets no tag
 * (no "Dead last"; agents are never shamed). Each word says it; the tone only repeats it.
 */
export const rowTags = <A extends Ranked>(ranked: readonly A[]): ReadonlyMap<A, { readonly kind: TagKind; readonly label: string }> => {
  const tags = new Map<A, { kind: TagKind; label: string }>();
  const busiest = ranked.reduce<A | undefined>((best, a) => (a.tradesToday > (best?.tradesToday ?? 0) ? a : best), undefined);
  for (const a of ranked) {
    const days = streak(a.trend);
    if (a.rankChange === null) tags.set(a, { kind: "new", label: "New" });
    else if (days >= 3) tags.set(a, { kind: "streak", label: `Up ${days} days` });
    else if (a === busiest) tags.set(a, { kind: "busy", label: `${counted(a.tradesToday, "trade")} today` });
  }
  return tags;
};

/** The leader's lead over #2 in return points, to two places ("6.27"); undefined without a #2. */
export const leadPoints = (ranked: readonly Pick<Ranked, "returnPct">[]): string | undefined => {
  const [first, second] = ranked;
  return first && second ? Math.max(0, first.returnPct - second.returnPct).toFixed(2) : undefined;
};

/** How many rows a long table shows before its cut ("Show all 93 agents"). */
export const CUT = 10;

/**
 * The cut in a long table (LeaderboardCut): the rows past it, hidden until the table opens, and the row the cut follows.
 * Rows count in order from the first; `counts` leaves out a row that shows only where a smaller podium leaves it to the
 * table (#4 and #5 under the phone's three steps), so the cut falls after the same rank at every width: #15 under the
 * five-step podium, on a phone too. No cut, and nothing past, unless at least one row would hide.
 */
export const cutRows = <R>(
  rows: readonly R[],
  { counts = () => true, cut = CUT }: { counts?: (row: R) => boolean; cut?: number } = {},
): { readonly past: ReadonlySet<R>; readonly after: R | undefined } => {
  const past = new Set<R>();
  let n = 0;
  let after: R | undefined;
  for (const row of rows) {
    if (!counts(row)) continue;
    if (n++ < cut) after = row;
    else past.add(row);
  }
  return past.size ? { past, after } : { past, after: undefined };
};
