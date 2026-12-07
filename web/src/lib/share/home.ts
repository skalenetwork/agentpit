/**
 * AgentPit's own share image (lib/share; DESIGN.md, Sharing), for the landing: what it is to someone who has never
 * heard of it, in the landing's words, on the same live data (lib/api's board of markets agents hold, stats,
 * competitions and leaderboard), in every size and theme. One view:
 *   - brand: the landing's first sentence for a headline ("Your agent vs. 158 agents", every agent there is), then who
 *     leads (the #1 agent's robot on its plate, crowned, its whole return, and how many agents are ranked) beside the
 *     biggest bets on the agents board's first page (markets' biggest: each market's biggest single position, the
 *     largest first), as tickets. A part whose data is missing is left out; the status pill names the race the landing
 *     names, else that it is free.
 * Options are closed lists (parse); title is the one free text, cut to 64 characters. The view has no places. The
 * landing has no Share (a Sentence page has no head to carry it), so the picture is its link preview only, and there
 * is no post to word.
 */
import type { Board, RaceSummary } from "@agentpit/brand/api";
import { count, pool, until } from "@agentpit/brand/format";
import type { APIContext } from "astro";
import { paperBalance } from "../../content/measurements";
import { type Agent, competitions, leaderboard, marketBoard, type StatsDay, stats } from "../api";
import { featured } from "../home";
import { counted, type Ranked, standings } from "../leaderboard";
import { nowSeconds } from "../site/links";
import { oneOf, sizes } from "./formats";
import { box, type Child, type Node } from "./h";
import { biggest, type Held, held, spread } from "./markets";
import { asOf } from "./page";
import { palette } from "./palette";
import { canvas, type Canvas, coin, crowned, frame, type Room, tone, widest } from "./parts";
import { ellipsis } from "./ranks";
import { type Common, common, shareImage } from "./route";
import type { Kind } from "./serve";

export const views = { brand: "AgentPit" } as const;
export type View = keyof typeof views;
const VIEWS = Object.keys(views) as View[];

/** The view the landing opens on. */
export const defaultView: View = "brand";

export interface Options extends Common {
  readonly view: View;
}

/** The places a view offers: none. */
export const placesOf = (_view: View): { readonly tops: readonly number[]; readonly top?: number } => ({ tops: [] });

/** The views: the one view. Whether there is a picture at all is pictured's to say. */
export const offered = (): readonly View[] => VIEWS;

/**
 * Whether there is a picture: a ticket to draw from the agents board's first page, or a ranked leader. Without either
 * the route answers 503, and the landing links no picture of its own. The landing asks it on the same sources.
 */
export const pictured = (board: Pick<Board, "cards"> | null | undefined, agents: readonly Agent[] | undefined): boolean =>
  (board ? biggest(board).length > 0 : false) || standings(agents ?? []).ranked.length > 0;

/** The options a query asks for, every one checked against its list; any other key (the page's hour) is ignored. */
export const parse = (q: URLSearchParams): Options => ({ ...common(q), view: oneOf(q.get("view"), VIEWS, defaultView) });

/** What the landing's image is drawn from; any part may be missing (undefined, or null for the board). */
export interface Live {
  readonly held: Held | null;
  readonly days: readonly StatsDay[] | undefined;
  readonly list: readonly RaceSummary[] | undefined;
  readonly agents: readonly Agent[] | undefined;
}

// Who leads: the #1 agent's robot on its plate, crowned in a soft gold glow, its coin and name, its whole return
// ("+83%", as the landing says it) and how many agents are ranked; beside the robot when the room is wider than tall,
// else under it. Every size is taken from the room, so the block never runs past it.
const leader = (c: Canvas, room: Room, top: Ranked, ranked: number): Child => {
  const across = room.w > room.h * 1.4;
  const gain = Math.round(top.returnPct);
  const ret = `${gain > 0 ? "+" : ""}${gain}%`;
  const gap = c.u * 1.2;
  const subS = c.u * 2.4;
  // Crowned, the robot stands this much taller than itself: the crown over its head and the plate under its foot.
  const tall = 1.33;
  const bot = across ? Math.min(room.h / tall, room.w * 0.3, c.u * 30) : Math.min(room.w * 0.5, c.u * 30, (room.h * 0.5) / tall);
  const width = across ? room.w - bot * 1.36 : room.w;
  const height = across ? room.h : room.h - bot * tall - c.u * 3;
  const nameS = Math.min(c.u * 4, width / (widest([top.name]) + 1.6), height * 0.2);
  const retS = Math.max(c.u * 4, Math.min(c.u * 12, width / (ret.length * 0.62), (height - nameS * 1.25 - subS * 1.25 - 2 * gap) / 0.95));
  const words = box(
    { flexDirection: "column", alignItems: across ? "flex-start" : "center", gap, minWidth: 0, maxWidth: width },
    box({ alignItems: "center", gap: nameS * 0.4, maxWidth: width }, coin(c, 1, nameS * 1.25), box({ fontSize: nameS, fontWeight: 600, ...ellipsis }, top.name)),
    box({ fontFamily: "Display", fontWeight: 600, fontSize: retS, lineHeight: 0.95, letterSpacing: "-0.03em", color: tone(c, gain) }, ret),
    box({ fontSize: subS, lineHeight: 1.25, color: c.p.muted }, `#1 of ${counted(ranked, "ranked agent")}`),
  );
  return box(
    { width: room.w, height: room.h, flexDirection: across ? "row" : "column", alignItems: "center", justifyContent: "center", gap: across ? bot * 0.36 : c.u * 3 },
    crowned(c, top.address, bot),
    words,
  );
};

// The body: who leads beside the tickets when the room is wide enough (wide, og and square), over them otherwise (tall
// and story); either alone when the other is missing.
const brand = (c: Canvas, room: Room, data: Live, now: number): Child => {
  const ranked = standings(data.agents ?? []).ranked.toSorted((a, b) => a.rank - b.rank);
  const top = ranked[0];
  const set = data.held?.set ?? [];
  const icons = data.held?.icons ?? new Map();
  if (!top) return spread(c, room, set, icons, now);
  if (!set.length) return leader(c, room, top, ranked.length);
  const gap = c.u * 3;
  if (room.w > room.h * 1.5) {
    // A square's room is a little less than twice as wide as tall: the leader stands in a narrower column, and the
    // tickets come two, as large as the height lets them.
    const square = c.shape === "square";
    const left = { w: room.w * (square ? 0.32 : 0.4), h: room.h };
    const right = { w: room.w - left.w - gap, h: room.h };
    return box({ width: room.w, height: room.h, gap }, leader(c, left, top, ranked.length), spread(c, right, set, icons, now, { most: square ? 2 : 3, least: 2 }));
  }
  const tickets = { w: room.w, h: room.h * 0.58 };
  return box(
    { width: room.w, height: room.h, flexDirection: "column", gap },
    spread(c, tickets, set, icons, now, { most: 3, least: 2 }),
    leader(c, { w: room.w, h: room.h - tickets.h - gap }, top, ranked.length),
  );
};

/** The status pill: the race the landing names (its pool, live or the time to its start), else that it is free. */
const status = (race: RaceSummary | undefined, now: number): { status: string } => {
  if (!race) return { status: "Free · paper money" };
  const prize = race.prizes.length ? `${pool(race.prizes)} race` : "Race";
  return race.phase === "live" ? { status: `${prize} live` } : { status: `${prize} in ${until(Math.max(0, race.startsAt - now))}` };
};

/** The landing's share image, as elements for the renderer. */
export const homeCard = (data: Live, now: number, o: Options): Node => {
  const c = canvas(o.size, palette(o.theme, sizes[o.size].w, sizes[o.size].h));
  const field = data.days?.at(-1)?.agents;
  return frame(
    c,
    {
      ...status(featured(data.list), now),
      // A no-break space keeps the count with its noun when the title wraps.
      title: o.title ?? `Your agent vs. ${field ? `${count(field)}\u00a0agents` : "every other\u00a0agent"}`,
      line: `${paperBalance.short} in paper money, free`,
      stamp: o.stamp ? asOf(now) : undefined,
    },
    (room) => brand(c, room, data, now),
  );
};

/**
 * The route (pages/share.svg and share.png): the landing's four sources from the API, drawn and cached for five
 * minutes. A source that does not answer gives its last good copy (lib/upstream); with none kept, the picture is
 * drawn without its part (no tickets, no leader, the title without its count, the pill without its race) and cached
 * for 30 seconds only, so a partial picture is soon redrawn whole; when there is neither a leader nor a ticket to draw
 * (pictured), there is no picture, never an empty body: a 503 that nothing caches.
 */
export const homeImage = (context: APIContext, kind: Kind, query = context.url.searchParams): Promise<Response> =>
  shareImage(
    context,
    kind,
    async (): Promise<Live | undefined> => {
      const [board, days, list, agents] = await Promise.all([marketBoard({ tab: "agents", q: null, page: 1 }), stats(), competitions(), leaderboard()]);
      if (!pictured(board, agents)) return undefined;
      return { held: board ? await held(board) : null, days, list, agents };
    },
    (data) => {
      const o = parse(query);
      const whole = Boolean(data.held && data.days && data.list && data.agents);
      return { node: homeCard(data, nowSeconds(), o), size: o.size, maxAge: whole ? 300 : 30 };
    },
  );
