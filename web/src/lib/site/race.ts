/**
 * The race helpers the competition pages share: where a race stands (stageOf), the list's order (sortRaces), the phase
 * Badge, places in words (nth, places), its prizes by place (prizeGroups, vacancies, prizeLine) and its podium
 * (podiumPlaces, podiumSteps). Pure, no class names; loads under plain bun (the tests).
 */
import type { Prize, RaceHead, RaceSummary } from "@agentpit/brand/api";
import { prize } from "@agentpit/brand/format";
import { agentHref } from "./links";
import { placed } from "./story";

const DAY = 86_400;

/** What a race page shows, by where the race is. */
export type Stage = "upcoming" | "locked" | "live" | "finalDay" | "closing" | "final";

export const stageOf = (race: RaceHead, now: number): Stage =>
  race.final ? "final" : race.phase === "ended" ? "closing" : race.phase === "live" && race.endsAt - now < DAY ? "finalDay" : race.phase;

/** Live first, then upcoming and starting soon, then ended; prize races before practice ones (as the live list sorts). */
export const sortRaces = <T extends RaceSummary>(list: readonly T[]): readonly T[] => {
  const order: Record<RaceHead["phase"], number> = { live: 0, upcoming: 1, locked: 1, ended: 2 };
  return list.toSorted(
    (a, b) =>
      order[a.phase] - order[b.phase] ||
      Number(!a.prizes.length) - Number(!b.prizes.length) ||
      (a.phase === "live" ? a.endsAt - b.endsAt : a.phase === "ended" ? b.endsAt - a.endsAt : a.startsAt - b.startsAt),
  );
};

/** The phase Badge: what it says, its tone and whether it has a dot (Starting soon is neutral with one, D4). */
export const phaseBadge = (race: Pick<RaceHead, "phase" | "final">): { label: string; tone: "live" | "accent" | "neutral"; dot: boolean } =>
  race.phase === "live"
    ? { label: "Live", tone: "live", dot: false }
    : race.phase === "upcoming"
      ? { label: "Entries open", tone: "accent", dot: false }
      : race.phase === "locked"
        ? { label: "Starting soon", tone: "neutral", dot: true }
        : { label: race.final ? "Final" : "Ended", tone: "neutral", dot: false };

const ordinal = new Intl.PluralRules("en-US", { type: "ordinal" });
const suffixes: Partial<Record<Intl.LDMLPluralRule, string>> = { one: "st", two: "nd", few: "rd" };
/** 1st, 2nd, 3rd, 4th. */
export const nth = (n: number) => `${n}${suffixes[ordinal.select(n)] ?? "th"}`;

/** A race's prizes from one place down, equal neighbours grouped: 4th to 10th, $20 each. `from` is a 0-based index. */
export const prizeGroups = (prizes: readonly Prize[], from = 0): readonly { from: number; to: number; prize: Prize }[] =>
  prizes
    .map((p, k) => ({ place: k + 1, p }))
    .slice(from)
    .reduce<{ from: number; to: number; prize: Prize }[]>((groups, { place, p }) => {
      const last = groups.at(-1);
      if (last && last.to === place - 1 && last.prize.usd === p.usd && last.prize.skl === p.skl) last.to = place;
      else groups.push({ from: place, to: place, prize: p });
      return groups;
    }, []);

/** Paid places nobody holds yet: those past the ranked agents (the standings list from #1). */
export const vacancies = (prizes: readonly Prize[], ranked: number) => prizeGroups(prizes, ranked);

/**
 * Where the standings' prize line falls: under the last paid place, the ranked row of that place or, while fewer have
 * ranked than are paid, the last vacant one. Null when nothing is paid or nothing lists under it.
 */
export const prizeLine = (paid: number, ranked: number, unranked: number): number | null => (paid > 0 && (ranked > paid || unranked > 0) ? paid : null);

/** "5th", or "4th to 10th". */
export const places = ({ from, to }: { from: number; to: number }) => (from === to ? nth(from) : `${nth(from)} to ${nth(to)}`);

/** How many seats a race's podium has: five when it pays five places (five winners), else three. */
export const podiumPlaces = (race: Pick<RaceSummary, "prizes">): 3 | 5 => (race.prizes.length >= 5 ? 5 : 3);

/**
 * A race's podium as Podium's steps: its top three (or `places`; the race page passes podiumPlaces), each with its
 * return and its prize as the bare amount ("$200", for its PrizeBadge). The race page, the Competitions page's hero
 * and its cards draw the same.
 */
export const podiumSteps = (race: Pick<RaceSummary, "standings" | "prizes">, places: 3 | 5 = 3) =>
  placed(race)
    .slice(0, places)
    .map((s) => {
      const p = race.prizes.at(s.rank - 1);
      return { place: s.rank, name: s.name, address: s.address, href: s.listed ? agentHref(s.address) : undefined, returnPct: s.returnPct, prize: p ? prize(p) : undefined };
    });

/**
 * A race nobody has entered yet as Podium's open seats: places 1 to 3 (or `places`), each its prize as the bare amount,
 * so the empty podium still shows what each seat pays. A practice race's seats carry none.
 */
export const openSteps = (race: Pick<RaceSummary, "prizes">, places: 3 | 5 = 3) =>
  Array.from({ length: places }, (_, i) => {
    const p = race.prizes.at(i);
    return { place: i + 1, open: true as const, prize: p ? prize(p) : undefined };
  });
