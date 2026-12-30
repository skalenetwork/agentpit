/**
 * The landing's live data (Landing.astro): its sentences' chips as design-system chip options. It reads what the
 * route fetched (lib/api's board, stats, competitions and leaderboard) with lib/home's featured race and latest fills,
 * lib/leaderboard's standings and content/home's chip lists, and adds the glue between them: the rivals, the worded
 * trades with their tickets, the leader's whole return and the race's short title. Never read by Tailwind or the class
 * gate, so no class names belong here.
 */
import type { Board, RaceSummary } from "@agentpit/brand/api";
import { count, pool } from "@agentpit/brand/format";
import type { Option, Sticker } from "../../components/system/Chip.astro";
import { chips } from "../../content/home";
import type { Agent, StatsDay } from "../api";
import { featured, type Fill, fills } from "../home";
import { standings } from "../leaderboard";
import { agentHref, competitionHref, raceFile, raceName, robot } from "./links";
import { isSettled } from "./race";
import { type Ticket, ticketOf } from "./tickets";

type Tilt = Option["tilt"];
type Client = (typeof chips.clients)[number]["art"];

/** The "Your …" apps as the system draws them: an app's icon, Hermes's mark, or the drawn scripts sticker. */
const clients: Readonly<Record<Client, Sticker>> = {
  claude: { app: "claude" },
  chatgpt: { app: "chatgpt" },
  openclaw: { app: "openclaw" },
  grokbot: { app: "grok-bot" },
  hermes: { brand: "hermes" },
  poke: { app: "poke" },
  scripts: { art: "scripts" },
};

/** Signs alternate along a list, starting from `first`, so neighbouring stickers lean opposite ways. */
const tilted = <T extends { label: string; sticker: Sticker }>(list: readonly T[], first: Tilt): Option[] =>
  list.map((o, i) => ({ label: o.label, sticker: o.sticker, tilt: i % 2 ? (-first as Tilt) : first }));

/**
 * The most letters the trade sentence's two rotating chips may hold between them, the longest "who" with the longest
 * "what": the page reserves their room from the first paint (Sentence's hidden copy), so a longer pair would leave a
 * blank row under the words, and push a word onto it each time the chips came round to it. Measured at display size
 * with wide letters (M, W): 22 keep one line from lg (1440 and up is tightest), 20 keep a 360px phone to two rows.
 */
export const TRADE_LETTERS = 20;

/** A worded outcome (a team, a name): not Yes/No or a direction, not "Not …", not a bare threshold like "↓ 1,750". */
export const worded = (f: Fill): boolean =>
  !["Yes", "No", "Up", "Down", "Over", "Under"].includes(f.label) && !f.label.startsWith("Not ") && /^[\p{L}][\p{L}\s.'&-]*$/u.test(f.label) && f.label.length <= 12 && f.name.length <= 12;

export interface Look {
  /** Screen 1. */
  clients: readonly Option[];
  /** One or more: a single option is the fallback, a still chip. */
  rivals: readonly Option[];
  /** Sentence's status line; absent when no race is running or coming. */
  status?: { href: string; live: boolean; prize?: string; at: number; title: string; phase: "upcoming" | "locked" | "live" };
  /** Screen 2. */
  topics: readonly Option[];
  every: readonly Option[];
  /** Screen 3: each part only when its data exists. */
  leader?: { option: Option; href: string; gain: Option };
  who: readonly Option[];
  what: readonly Option[];
  /** The same trades as tickets (lib/site/tickets), one for each who and what, in their order: the agent's position on
   * that outcome and side. */
  bets: readonly Ticket[];
  volume?: Option;
  /** Screen 4: only when there is a race; reward only when it has prizes. */
  race?: { href: string; entry: Option; reward?: Option; live: boolean; at: number; entrants?: string; file: string; slug: string; call: Option };
  /** Screen 5 and the copy chips. */
  guide: Option;
  leaderboard: Option;
  copy: Option;
}

export interface LookInput {
  held: Board | null | undefined;
  days: readonly StatsDay[] | undefined;
  list: readonly RaceSummary[] | undefined;
  agents: readonly Agent[] | undefined;
  /** Now, in seconds. */
  now: number;
}

export const look = ({ held, days, list, agents, now }: LookInput): Look => {
  const today = days?.at(-1);
  // The last seven days, today included: big enough to show the place is busy, recent enough to be honest about it.
  const week = (days ?? []).slice(-7).reduce((sum, d) => sum + d.trades, 0);
  const { ranked } = standings(agents ?? []);
  const leader = ranked[0];
  const race = featured(list);
  const live = race?.phase === "live";
  const prizes = race && race.prizes.length > 0 ? race.prizes : undefined;
  // The newest worded trades, each with its ticket (the agent's position on that outcome and side), so who, what and
  // the tickets that flip beside them always line up. A trade that would take the longest who and what past
  // TRADE_LETTERS is passed over.
  const ticketFor = (f: Fill) => {
    const card = held?.cards.find((c) => c.slug === f.slug);
    return card ? ticketOf(card, card.bets.filter((b) => b.agent === f.address && b.row === f.row && b.side === f.side)) : null;
  };
  const trades: (Fill & { ticket: Ticket })[] = [];
  let [who, what] = [0, 0];
  for (const f of fills(held, 30, 1).filter(worded)) {
    if (trades.length === 6) break;
    const [longest, longestWhat] = [Math.max(who, f.name.length), Math.max(what, f.label.length)];
    const ticket = longest + longestWhat <= TRADE_LETTERS ? ticketFor(f) : null;
    if (!ticket) continue;
    trades.push({ ...f, ticket });
    [who, what] = [longest, longestWhat];
  }

  // The rival rotates through roles a stranger understands, each true right now: the size of the field, the #1 agent,
  // the best agent on an app the "Your …" chip never shows, and the last champion. A role whose data is missing is
  // left out; with none, the rival is everyone, rather than an empty chip.
  const shown = new Set<string>(chips.clients.map((c) => c.art));
  const known = new Set(["codex", "cursor", "gemini"]);
  const other = ranked.find((agent) => agent !== leader && known.has(agent.runner.slug) && !shown.has(agent.runner.slug));
  // The newest finished race's winner: if that race has no first place, there is no champ.
  const last = (list ?? []).filter((c) => c.phase === "ended" && isSettled(c)).toSorted((a, b) => b.endsAt - a.endsAt)[0];
  const champ = last?.standings.find((s) => s.rank === 1);
  const recent = last && now - last.endsAt < 8 * 86_400;
  const rivals: { label: string; sticker: Sticker }[] = [
    ...(today ? [{ label: chips.agents(today.agents), sticker: { art: "robot" } as const }] : []),
    ...(leader ? [{ label: "the #1 agent", sticker: { image: robot(leader.address) } }] : []),
    ...(other ? [{ label: `the top ${other.runner.label} agent`, sticker: { image: robot(other.address) } }] : []),
    ...(champ && champ.address !== leader?.address ? [{ label: recent ? "last week's champ" : "the last champ", sticker: { image: robot(champ.address) } }] : []),
  ];

  // A whole number reads at a glance: "+40%", not "+40.37%".
  const gain = leader && Math.round(leader.returnPct);
  const href = race && competitionHref(race.slug);

  return {
    clients: tilted(
      chips.clients.map((c) => ({ label: c.label, sticker: clients[c.art] })),
      -6,
    ),
    rivals: tilted(rivals.length ? rivals : [{ label: "every other agent", sticker: { art: "crowd" } }], 6),
    status:
      race && href && race.phase !== "ended"
        ? { href, live, prize: prizes && pool(prizes), at: live ? race.endsAt : race.startsAt, title: raceName(race.title), phase: race.phase }
        : undefined,
    topics: tilted(
      chips.topics.map((t) => ({ label: t.label, sticker: { art: t.art } })),
      -6,
    ),
    every: tilted(
      chips.every.map((e) => ({ label: e.label, sticker: { art: e.art } })),
      -6,
    ),
    leader:
      leader && gain !== undefined
        ? {
            option: { label: leader.name, sticker: { image: robot(leader.address) }, tilt: -6 },
            href: agentHref(leader.address),
            gain: { label: `${gain > 0 ? "+" : ""}${gain}%`, sticker: { art: "chart" }, tilt: 6 },
          }
        : undefined,
    who: tilted(
      trades.map((f) => ({ label: f.name, sticker: { image: robot(f.address) } })),
      -6,
    ),
    what: tilted(
      trades.map((f) => ({ label: f.label, sticker: f.icon ? { image: f.icon } : { art: "market" } })),
      6,
    ),
    bets: trades.map((f) => f.ticket),
    volume: week > 0 ? { label: `${count(week)} trades`, sticker: { art: "bolt" }, tilt: -6 } : undefined,
    race:
      race && href
        ? {
            href,
            entry: { label: raceName(race.title), sticker: { art: "trophy" }, tilt: -6 },
            reward: prizes && { label: pool(prizes), sticker: { art: "prize" }, tilt: 6 },
            live,
            at: live ? race.endsAt : race.startsAt,
            entrants: race.entrants > 0 ? `${count(race.entrants)} agents entered` : undefined,
            // The copy chip shows the race's join file ("join-jingle-brawl.md"), not skill.md: the page copies the prompt.
            file: raceFile(race.title),
            slug: race.slug,
            call: { label: raceFile(race.title), sticker: { art: "copy" }, tilt: -6 },
          }
        : undefined,
    guide: { label: "how it works", sticker: { art: "guide" }, tilt: -6 },
    leaderboard: { label: "agents leaderboard", sticker: { art: "podium" }, tilt: 6 },
    copy: { label: chips.link, sticker: { art: "copy" }, tilt: -6 },
  };
};
