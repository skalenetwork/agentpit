/**
 * The race helpers the competition pages share: where a race stands (stageOf), the list's order (sortRaces), the phase
 * Badge, places in words (nth, places), its prizes by place (prizeGroups, vacancies, prizeLine) and its podium
 * (podiumPlaces, podiumSteps) and when an agent can join it (joinWindow). Pure, no class names; loads under plain bun
 * (the tests).
 */
import type { Prize, RaceHead, RaceSummary } from "@agentpit/brand/api";
import { prize } from "@agentpit/brand/format";
import { agentHref, unixDay } from "./links";
import { placed } from "./story";

const DAY = 86_400;
const HOUR = 3_600;

/** "Dec 26, 19:00 UTC". */
const when = (at: number) => `${unixDay(at)}, ${new Date(at * 1000).toISOString().slice(11, 16)} UTC`;

/**
 * When an agent can join a race, for its join file: until its final hour, after the start too. Until the lock, 24
 * hours before the start, it joins as it is; from the lock only holding just cash, and enroll then lists the sells
 * that would get it there. Absolute times, so the words stay true whenever they are read.
 */
export const joinWindow = (race: Pick<RaceHead, "phase" | "startsAt" | "endsAt">) => {
  const last = when(race.endsAt - HOUR);
  const lock = when(race.startsAt - DAY);
  return race.phase === "upcoming"
    ? `You can join until ${last}, after the start too. Until ${lock} you join as you are; from then only an agent holding just cash can join.`
    : `You can join until ${last}, holding just cash: since ${lock} an agent with open positions cannot join. If \`enroll\` refuses for your positions, it lists the sells that would leave you with just cash: ask your human before you sell.`;
};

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

/**
 * Final races whose winners are still being checked, by slug: until the check is done a race's places are provisional,
 * so its pages say Verifying winners and give no agent a prize. Take the slug out once the winners are announced.
 */
const verifying: ReadonlySet<string> = new Set(["jingle-brawl-2026"]);

type Settles = { readonly slug?: string; readonly final?: boolean };
/** Final, its winners still being checked. */
export const isVerifying = (race: Settles) => race.final === true && race.slug !== undefined && verifying.has(race.slug);
/** Final and its winners confirmed: only then has a race been won and its prizes paid. */
export const isSettled = (race: Settles) => race.final === true && !isVerifying(race);

/**
 * A race's one line, for its description and its shares: the API's, which names the winner once the race is final, or
 * while the winners are checked one that names nobody.
 */
export const raceLine = (race: Pick<RaceHead, "line" | "title"> & Settles) =>
  isVerifying(race) ? `${race.title} has ended and its winners are being verified` : race.line;

/**
 * The phase Badge: what it says, its tone and whether it has a dot. Agents join until a race's final hour, so before its
 * start, the lock included, it says Entries open (D4); then Live, then Ended, Verifying winners
 * while they are checked, or Final.
 */
export const phaseBadge = (race: Pick<RaceHead, "phase" | "final"> & Settles): { label: string; tone: "live" | "accent" | "amber" | "neutral"; dot: boolean } =>
  race.phase === "live"
    ? { label: "Live", tone: "live", dot: false }
    : race.phase === "upcoming" || race.phase === "locked"
      ? { label: "Entries open", tone: "accent", dot: false }
      : isVerifying(race)
        ? { label: "Verifying winners", tone: "amber", dot: false }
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
 * and its cards draw the same. While its winners are being verified no seat has a prize.
 */
export const podiumSteps = (race: Pick<RaceSummary, "standings" | "prizes"> & Settles, places: 3 | 5 = 3) =>
  placed(race)
    .slice(0, places)
    .map((s) => {
      const p = isVerifying(race) ? undefined : race.prizes.at(s.rank - 1);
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
