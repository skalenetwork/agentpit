/**
 * A competition page's story: what the race's live data says beyond its table, derived here so the parts only lay it
 * out. Every figure comes from the API's race (docs/API.md, GET /competitions/{slug}); nothing is made up.
 *   - lead changes: who held #1 at each series column, and when it changed hands. A change seen only in a live race's
 *     read column (the hour has not closed) is provisional: the API counts it now and can take it back, so it is not
 *     numbered and the count of closed-hour changes (countedChanges) never goes down; once over, it equals race.leadChanges;
 *   - hour columns: the whole hours of the run so far (an ended race's series also carries its end, which hoursLed
 *     never counts); runs at #1: the longest unbroken stretch of those one agent held #1;
 *   - movers: places gained or lost since 00:00 UTC (rankChange, live only);
 *   - joins: entries after the start (runStartsAt is the later of the start and the entry);
 *   - the feed: trades and payouts from the tape (one agent's run of the same kind folded into one row, and payouts on
 *     one market within ten minutes folded across agents), lead changes and joins, newest first, with the latest lead
 *     change always in view;
 *   - lane tones: the top five lanes in the series colours by ./series (DESIGN.md, Charts), your agent in ink;
 *   - the race chart's lanes: every agent's place in the top ten step by step, and its time there.
 * No class names here. It loads under plain bun (the tests).
 */
import type { Race, RaceSummary, Standing, TapeFill } from "@agentpit/brand/api";
import { count } from "@agentpit/brand/format";
import { type SeriesTone, seriesTones } from "./series";

export type Placed = Standing & { rank: number };

/** The ranked standings, in place order. */
export const placed = (race: Pick<RaceSummary, "standings">): readonly Placed[] => race.standings.filter((s): s is Placed => s.rank !== null);

/** When each series column was read: the whole UTC hours, then the read itself (now while live, the end once over). */
export const columnTimes = (race: Pick<Race, "series" | "phase" | "builtAt" | "endsAt">): readonly number[] => [
  ...race.series.at,
  race.phase === "live" ? race.builtAt : race.endsAt,
];

/** Who held #1 at each column (an address), or null where no line was at #1. */
export const holders = (race: Pick<Race, "series">): readonly (string | null)[] => {
  const n = Math.max(0, ...race.series.lines.map((l) => l.ranks.length));
  return Array.from({ length: n }, (_, i) => race.series.lines.find((l) => l.ranks[i] === 1)?.address ?? null);
};

export interface LeadChange {
  /** The column's time: when the new leader was first seen at #1. */
  at: number;
  /** 1 for the first change of the race; null while provisional (it is numbered once its hour closes). */
  nth: number | null;
  /** Seen only in a live race's read column: the hour has not closed, so the change can still be taken back. */
  provisional: boolean;
  to: { address: string; name: string };
  from: { address: string; name: string };
}

const nameOf = (race: Pick<Race, "standings">) => {
  const names = new Map(race.standings.map((s) => [s.address, s.name]));
  return (address: string) => names.get(address) ?? `${address.slice(0, 6)}…${address.slice(-4)}`;
};

/**
 * Every change of #1 from one column to the next, oldest first, with who and when: the API's leadChanges. A change
 * first seen in a live race's read column (the column after the last whole hour) is provisional and not numbered. The
 * column is found by its index, never its time: an ended race's last two columns share the end's time.
 */
export const leadChanges = (race: Pick<Race, "series" | "standings" | "phase" | "builtAt" | "endsAt">): readonly LeadChange[] => {
  const times = columnTimes(race);
  const name = nameOf(race);
  const read = race.phase === "live" ? race.series.at.length : Number.POSITIVE_INFINITY;
  const out: LeadChange[] = [];
  let n = 0;
  let before: string | null = null;
  holders(race).forEach((holder, i) => {
    if (holder && before && holder !== before) {
      const provisional = i >= read;
      out.push({ at: times[i] ?? race.builtAt, nth: provisional ? null : ++n, provisional, to: { address: holder, name: name(holder) }, from: { address: before, name: name(before) } });
    }
    if (holder) before = holder;
  });
  return out;
};

/** How many times #1 changed hands in closed hours: a figure that never goes back down (race.leadChanges once over). */
export const countedChanges = (race: Pick<Race, "series" | "standings" | "phase" | "builtAt" | "endsAt">): number => leadChanges(race).filter((c) => !c.provisional).length;

/**
 * The whole hour columns of the run so far: the series' times before the end. An ended race's series ends on the end
 * itself, a column the API's hoursLed never counts: this is the basis every agent's hoursLed is counted on.
 */
export const hourColumns = (race: Pick<Race, "series" | "endsAt">): number => race.series.at.filter((t) => t < race.endsAt).length;

/** The longest unbroken run of hour columns at #1 (the read and end columns aside), or null when no one has led an hour. */
export const longestRun = (race: Pick<Race, "series" | "standings" | "endsAt">): { address: string; name: string; hours: number } | null => {
  const hours = holders(race).slice(0, hourColumns(race));
  let best: { address: string; hours: number } | null = null;
  let run = 0;
  hours.forEach((holder, i) => {
    run = holder && holder === hours[i - 1] ? run + 1 : holder ? 1 : 0;
    if (holder && run > (best?.hours ?? 0)) best = { address: holder, hours: run };
  });
  const found = best as { address: string; hours: number } | null;
  return found ? { ...found, name: nameOf(race)(found.address) } : null;
};

/** Places gained since 00:00 UTC (live only): the biggest risers, then the biggest fallers. */
export const movers = (race: Pick<RaceSummary, "standings">, up = 3, down = 2): { risers: readonly Placed[]; fallers: readonly Placed[] } => {
  const moved = placed(race).filter((s) => s.rankChange !== null && s.rankChange !== 0);
  return {
    risers: moved.filter((s) => (s.rankChange ?? 0) > 0).toSorted((a, b) => (b.rankChange ?? 0) - (a.rankChange ?? 0) || a.rank - b.rank).slice(0, up),
    fallers: moved.filter((s) => (s.rankChange ?? 0) < 0).toSorted((a, b) => (a.rankChange ?? 0) - (b.rankChange ?? 0) || a.rank - b.rank).slice(0, down),
  };
};

/** Trades in the run across every entrant, and how many entrants traded. */
export const tradeTotals = (race: Pick<RaceSummary, "standings">) => ({
  trades: race.standings.reduce((sum, s) => sum + s.trades, 0),
  traders: race.standings.filter((s) => s.trades > 0).length,
});

/** Hours at #1 by agent, most first: each agent's hoursLed, which add up to the hour columns so far. */
export const hoursAtTop = (race: Pick<RaceSummary, "standings">): readonly { address: string; name: string; rank: number | null; hours: number }[] =>
  race.standings
    .filter((s) => s.hoursLed > 0)
    .map((s) => ({ address: s.address, name: s.name, rank: s.rank, hours: s.hoursLed }))
    .toSorted((a, b) => b.hours - a.hours || (a.rank ?? 1e9) - (b.rank ?? 1e9));

export type LaneTone = SeriesTone | "ink" | "line" | "muted";

/**
 * The race's lane tones: the top five in the series colours (#1 accent, the others by address, ./series), the
 * visitor's agent below them in ink, every other lane in line. Returns the tone of one standing.
 */
export const laneTone = (race: Pick<RaceSummary, "standings">, agent?: string): ((s: Pick<Standing, "address">) => LaneTone) => {
  const tones = seriesTones(placed(race).toSorted((a, b) => a.rank - b.rank));
  const own = agent?.toLowerCase();
  return (s) => tones.get(s.address.toLowerCase()) ?? (own !== undefined && s.address.toLowerCase() === own ? "ink" : "line");
};

/** One agent's lane through the race's top places (raceLanes): its place at each step, null while outside them. */
export interface Lane {
  readonly address: string;
  readonly name: string;
  readonly listed: boolean;
  readonly ranks: readonly (number | null)[];
  readonly tone: LaneTone;
  /** Its place at the last step (null: outside the top), the last step it held one, and its best. */
  readonly end: number | null;
  readonly last: number;
  readonly best: number;
  /** Its time in the top: the hour columns it held a place in, and those in 24-hour days, rounded. */
  readonly hours: number;
  readonly days: number;
  /** Where it stands now, and its return. */
  readonly place: number | null;
  readonly ret: number | null;
}

const DAY = 86_400;

/**
 * The race as a bump chart, geometry aside (the race chart, components/site/CompetitionRace, and the share images,
 * lib/share): a step a day (half a day for a race under five days), at most 24, each step the series' hour at or before
 * its moment and the last step the standings themselves (while live, now). Every agent that held a place in the top
 * `top` at some step has a lane, toned by laneTone, sorted to be drawn bottom up: the hairlines, the visitor's agent,
 * then the coloured five with #1 last. A lane's time in the top counts the whole hours (hourColumns), not the steps.
 */
export const raceLanes = (race: Pick<Race, "standings" | "series" | "startsAt" | "endsAt" | "builtAt" | "phase">, agent?: string, top = 10) => {
  const t0 = race.startsAt;
  const t1 = race.phase === "live" ? Math.min(race.builtAt, race.endsAt) : race.endsAt;
  const at = race.series.at;
  const stepSec = t1 - t0 >= 5 * DAY ? DAY : DAY / 2;
  const steps = Math.min(24, Math.max(2, Math.round((t1 - t0) / stepSec)));
  const hourAt = (t: number) => {
    let i = 0;
    while (i + 1 < at.length && at[i + 1]! <= t) i++;
    return i;
  };
  const columns = Array.from({ length: steps + 1 }, (_, k) => hourAt(t0 + (k * (t1 - t0)) / steps));
  const hours = hourColumns(race);
  const now = new Map(race.standings.map((s) => [s.address.toLowerCase(), s]));
  const inTop = (r: number | null | undefined) => (r != null && r <= top ? r : null);
  const toneOf = laneTone(race, agent);
  const order = (tone: LaneTone) => (tone === "line" || tone === "muted" ? 0 : tone === "ink" ? 1 : tone === "accent" ? 3 : 2);
  const lanes = race.series.lines
    .map((line): Lane | null => {
      const address = line.address.toLowerCase();
      const standing = now.get(address);
      const ranks = columns.map((i, k) => (k === steps ? inTop(standing?.rank) : inTop(line.ranks[i])));
      const held = ranks.filter((r): r is number => r !== null);
      if (held.length === 0) return null;
      const inTopHours = line.ranks.slice(0, hours).filter((r) => inTop(r) !== null).length;
      return {
        address,
        name: standing?.name ?? `${address.slice(0, 6)}…`,
        listed: standing?.listed ?? false,
        ranks,
        tone: standing ? toneOf(standing) : "line",
        end: ranks[steps]!,
        last: ranks.findLastIndex((r) => r !== null),
        best: Math.min(...held),
        hours: inTopHours,
        days: Math.round(inTopHours / 24),
        place: standing?.rank ?? null,
        ret: standing?.returnPct ?? null,
      };
    })
    .filter((l): l is Lane => l !== null)
    .toSorted((p, q) => order(p.tone) - order(q.tone));
  /** The moment of step k (seconds). */
  const time = (k: number) => t0 + (k * (t1 - t0)) / steps;
  return { steps, time, lanes };
};

/**
 * A lane's line: level at each step, joined to the next by an S-curve (both controls at the middle, so it leaves and
 * lands flat), broken where it leaves the top and starting again where it comes back. x maps a step, y a place (null:
 * below the top).
 */
export const bumpPath = (ranks: readonly (number | null)[], x: (k: number) => number, y: (r: number | null) => number): string => {
  let d = "";
  for (let k = 1; k < ranks.length; k++) {
    const [r0, r1] = [ranks[k - 1]!, ranks[k]!];
    if (r0 === null && r1 === null) continue;
    const [x0, x1, y0, y1] = [x(k - 1), x(k), y(r0), y(r1)];
    const mid = ((x0 + x1) / 2).toFixed(1);
    const from = `${x0.toFixed(1)} ${y0.toFixed(1)}`;
    d += `${d.endsWith(from) ? "" : `M${from}`}C${mid} ${y0.toFixed(1)} ${mid} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return d;
};

/**
 * One row of the tape: a fill; a run of one agent's fills of the same kind folded together (a burst of payouts to
 * one agent); or payouts on one market within ten minutes folded across agents (a market settling).
 */
export interface Trades {
  /** The newest fill of the row: who, what kind, which market, when. */
  fill: TapeFill;
  /** The row's dollars, summed. */
  usd: number;
  /** How many markets the row touched (one when folded across agents). */
  markets: number;
  /** How many agents the row covers (one when folded across markets). */
  agents: number;
  /** The outcome every fill of the row shares, else null. */
  outcome: string | null;
}

/** How close in time payouts on one market must be to fold into one row: one settlement pays everyone at once. */
export const SETTLE_WINDOW = 600;

/**
 * The tape newest first, folded: payouts on one market within SETTLE_WINDOW of the row's newest become one row across
 * agents ("7 agents were paid"); otherwise a run of one agent's fills of one kind (bought, sold, paid) becomes one
 * row across markets. A row never folds both ways.
 */
export const trades = (tape: readonly TapeFill[]): readonly (Trades & { at: number })[] => {
  const out: (Trades & { at: number; who: Set<string>; where: Set<string> })[] = [];
  for (const fill of tape.toSorted((a, b) => b.at - a.at)) {
    const settled =
      fill.kind === "payout" ? out.find((row) => row.fill.kind === "payout" && row.where.size === 1 && row.fill.market === fill.market && row.at - fill.at <= SETTLE_WINDOW) : undefined;
    const last = out.at(-1);
    const run = last && last.who.size === 1 && last.fill.address === fill.address && last.fill.kind === fill.kind ? last : undefined;
    const row = settled ?? run;
    if (row) {
      row.usd += fill.usd;
      row.who.add(fill.address);
      row.where.add(fill.market);
      row.agents = row.who.size;
      row.markets = row.where.size;
      if (row.outcome !== fill.outcome) row.outcome = null;
    } else {
      out.push({ at: fill.at, fill, usd: fill.usd, markets: 1, agents: 1, outcome: fill.outcome, who: new Set([fill.address]), where: new Set([fill.market]) });
    }
  }
  return out.map(({ at, fill, usd, markets, agents, outcome }) => ({ at, fill, usd, markets, agents, outcome }));
};

/**
 * A tape row in words, shared by the competition's feed and the Leaderboard's latest trades: who did what (the title),
 * the market (the sub, with the count when a run touched several) and the tile's name. A row across agents names no
 * one, so it links no agent.
 */
export const tradeWords = (t: Trades): { title: string; sub: string; label: string } => {
  const one = t.markets === 1 && t.outcome;
  const sub = t.markets > 1 ? `${count(t.markets)} markets · ${t.fill.question}` : t.fill.question;
  if (t.fill.kind === "payout")
    return { title: t.agents > 1 ? `${count(t.agents)} agents were paid${t.outcome ? ` on ${t.outcome}` : ""}` : `${t.fill.name} was paid${one ? ` on ${t.outcome}` : ""}`, sub, label: "Paid" };
  const verb = t.fill.kind === "buy" ? "bought" : "sold";
  return { title: `${t.fill.name} ${verb}${one ? ` ${t.outcome}` : ""}`, sub, label: t.fill.kind === "buy" ? "Bought" : "Sold" };
};

export type Event =
  | ({ kind: "trade"; at: number } & Trades)
  | { kind: "lead"; at: number; change: LeadChange }
  | { kind: "joins"; at: number; standings: readonly Standing[] };

/**
 * The race's activity, newest first: the tape's trades and payouts (runs folded), the lead changes and the late
 * entries, all of them one row at the newest one's time (however many joined: fewer rows). While agents trade the tape
 * tells the story and only the latest lead change keeps a row (the stat cards count them all); without a tape (before
 * the start, or once it is final) the lead changes are the story. When a burst of trades would push the lead change
 * out, it takes the last row: it is older than every row above it, so the order holds.
 */
export const feed = (race: Race, limit = 8): readonly Event[] => {
  const changes = leadChanges(race);
  const tape = trades(race.tape);
  const latest = changes.at(-1);
  const leads = tape.length ? (latest ? [latest] : []) : changes;
  const late = race.standings.filter((s) => s.runStartsAt > race.startsAt && !s.disqualified).toSorted((a, b) => b.runStartsAt - a.runStartsAt);
  const shown = [
    ...tape.map((row): Event => ({ kind: "trade", ...row })),
    ...leads.map((change): Event => ({ kind: "lead", at: change.at, change })),
    ...(late[0] ? [{ kind: "joins", at: late[0].runStartsAt, standings: late } as const] : []),
  ]
    .toSorted((a, b) => b.at - a.at)
    .slice(0, limit);
  if (latest && limit > 1 && !shown.some((e) => e.kind === "lead")) shown.splice(limit - 1, 1, { kind: "lead", at: latest.at, change: latest });
  return shown;
};
