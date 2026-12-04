/**
 * The competitions' share image (lib/share; DESIGN.md, Sharing): every race (lib/api competitions), as the
 * Competitions page sorts them, in every size and theme. One view:
 *   - races: the races still open, live first, then the next to start, each on its row: the prize pool as its sticker,
 *     the name, the time to the end (or the start) and the agents in, with the first robots; as many as the room takes.
 *     With none open, the latest ended race as the page lists it (prize races before practice ones): once final, its
 *     winner, crowned, its return and its prize; before that, who was #1 at the bell, with no prize, as nothing is paid.
 * Options are closed lists (parse); title is the one free text, cut to 64 characters. The view has no places.
 */
import type { RaceSummary } from "@agentpit/brand/api";
import { count, pct, pool, prize, until } from "@agentpit/brand/format";
import type { APIContext } from "astro";
import { competitions } from "../api";
import { counted } from "../leaderboard";
import { nowSeconds, raceName } from "../site/links";
import { sortRaces } from "../site/race";
import { placed } from "../site/story";
import { oneOf, sizes } from "./formats";
import { box, type Child, type Node } from "./h";
import { asOf, crowd } from "./page";
import { palette } from "./palette";
import { canvas, type Canvas, coin, crowned, ems, frame, panel, type Room, standing, sticker, tone } from "./parts";
import { ellipsis } from "./ranks";
import { type Common, common, shareImage } from "./route";
import type { Kind } from "./serve";

export const views = { races: "Races" } as const;
export type View = keyof typeof views;
const VIEWS = Object.keys(views) as View[];

/** The view the competitions open on. */
export const defaultView: View = "races";

export interface Options extends Common {
  readonly view: View;
}

/** The places a view offers: none, the races are drawn as the room takes them. */
export const placesOf = (_view: View): { readonly tops: readonly number[]; readonly top?: number } => ({ tops: [] });

/** The views there is something to draw for: the one view, once there is a race (open races or the latest result). */
export const offered = (list: readonly RaceSummary[] | undefined): readonly View[] => (list?.length ? VIEWS : []);

/** What the prize races that are final have paid. */
const paidOut = (list: readonly RaceSummary[]) => list.filter((r) => r.final).flatMap((r) => r.prizes);

/** The post's words. */
export const shareText = (list: readonly RaceSummary[] | undefined): string => {
  const paid = paidOut(list ?? []);
  return `Free AI agent trading races with real prizes${paid.length ? `: ${pool(paid)} paid in SKL so far` : ""}.`;
};

/** The options a query asks for, every one checked against its list; any other key (the page's hour) is ignored. */
export const parse = (q: URLSearchParams): Options => ({ ...common(q), view: oneOf(q.get("view"), VIEWS, defaultView) });

const isOpen = (race: RaceSummary) => race.phase !== "ended";

/** When a race ends (live) or starts, in words. */
const clock = (race: RaceSummary, now: number) => (race.phase === "live" ? `Ends in ${until(Math.max(0, race.endsAt - now))}` : `Starts in ${until(Math.max(0, race.startsAt - now))}`);

// The open races, one row each: the pool as its sticker, every pool the same one (the first place's shape and tint,
// as a race's headline money, never a place taken from the row), or for a practice race its first robot (an open seat
// while nobody is in); the name over its clock and the agents in, the first robots at the row's end (under the words
// in tall and story, so the words keep the width, and smaller with several rows, so each row keeps its air). Every
// name at one size. One race alone takes the whole room, larger.
const rows = (c: Canvas, room: Room, races: readonly RaceSummary[], now: number): Child => {
  const gap = c.u * 2;
  const most = c.size === "story" ? 5 : c.shape === "tall" ? 4 : 3;
  const shown = races.slice(0, Math.min(most, Math.max(1, Math.floor((room.h + gap) / (c.u * 14 + gap)))));
  const n = shown.length;
  const one = n === 1;
  const rowH = one ? Math.min(room.h, c.u * 44) : Math.min(c.u * (c.size === "story" ? 26 : 22), (room.h - (n - 1) * gap) / n);
  const pad = Math.min(rowH * 0.16, c.u * 4);
  const art = Math.min(rowH * 0.8, c.u * (one ? 30 : 20));
  const below = c.shape === "tall" || (one && c.shape !== "wide");
  const faces = c.shape === "wide" || below ? 5 : 3;
  const face = Math.min(rowH * (below && !one ? 0.24 : 0.3), c.u * (one ? 7 : 5.4));
  const crowdW = face + (faces - 1) * face * 0.72;
  const inner = c.u * 3;
  const text = room.w - 2 * pad - art - inner - (below ? 0 : crowdW + inner);
  // One size for every name: the largest at which they all fit, down to a floor; only a name longer still ends in an
  // ellipsis.
  const nameS = Math.max(c.u * 3, Math.min(rowH * (one ? 0.2 : 0.24), c.u * (one ? 8 : 5.4), ...shown.map((race) => text / ems(raceName(race.title), "Display"))));
  return box(
    { width: room.w, height: room.h, flexDirection: "column", justifyContent: "center", gap },
    shown.map((race) => {
      const name = raceName(race.title);
      const metaS = Math.min(rowH * (one ? 0.2 : 0.24) * 0.56, c.u * (one ? 3.2 : 2.8));
      const live = race.phase === "live";
      const robots = race.standings.slice(0, faces).map((s) => s.address);
      const lead = race.prizes.length
        ? sticker(c, 1, pool(race.prizes), art)
        : box(
            { width: art, height: art, alignItems: "center", justifyContent: "center", flexShrink: 0 },
            robots[0]
              ? standing(c, robots[0], art * 0.7)
              : box({ width: art * 0.7, height: art * 0.7, borderRadius: art * 0.7 * 0.26, border: `${Math.max(2, c.u * 0.3)}px dashed ${c.p.line}` }),
          );
      // The clock and the agents in: one line under the name; or, with the robots under the words, the clock alone and
      // the agents in beside the robots (alone, over them); or, alone and wide, the clock over the agents in.
      const dot = box({ width: metaS * 0.5, height: metaS * 0.5, marginRight: metaS * 0.15, borderRadius: 999, flexShrink: 0, backgroundColor: live ? c.p.live : c.p.hue.accent, boxShadow: `0 0 0 ${metaS * 0.2}px ${c.p.line}` });
      const when = box({ color: c.p.ink, fontWeight: 600, whiteSpace: "nowrap", flexShrink: 0 }, clock(race, now));
      const who = [race.entrants ? `${counted(race.entrants, "agent")} in` : "Be the first in", race.prizes.length ? null : "Practice"].filter(Boolean).join(" · ");
      const type = { fontSize: metaS, lineHeight: 1.25, color: c.p.muted, minWidth: 0 };
      const people = crowd(c, robots, face);
      const clockLine = box({ ...type, alignItems: "center", gap: metaS * 0.45 }, dot, when);
      const meta = below
        ? one
          ? [clockLine, box({ ...type, ...ellipsis }, who), people ? box({ marginTop: c.u * 0.6 }, people) : null]
          : [clockLine, box({ ...type, alignItems: "center", gap: c.u * 1.4, marginTop: c.u * 0.6 }, people, box({ ...ellipsis }, who))]
        : one
          ? box({ ...type, flexDirection: "column", gap: c.u * 0.8 }, clockLine, box({}, who))
          : box({ ...type, alignItems: "center", gap: metaS * 0.45 }, dot, when, box({ flexShrink: 0 }, "·"), box({ ...ellipsis }, who));
      return box(
        { ...panel(c), borderRadius: Math.min(rowH * 0.24, c.u * 4), alignItems: "center", gap: inner, height: rowH, padding: `0 ${pad}px` },
        lead,
        box(
          { flex: 1, minWidth: 0, flexDirection: "column", gap: c.u * (one ? 1.8 : 1) },
          box({ fontFamily: "Display", fontWeight: 600, fontSize: nameS, lineHeight: 1.05, letterSpacing: "-0.02em", ...ellipsis }, name),
          meta,
        ),
        below ? null : people,
      );
    }),
  );
};

// With none open, the latest ended race's #1: its robot on its plate, crowned in a soft gold glow, its coin, what it
// did, its name and its return; once the race is final it won, and its prize sticker shows; before, it led at the bell
// and nothing is paid yet. Beside the robot when the room is half as wide again as tall (wide, og and square), under
// it otherwise, the return no larger than its column takes beside the sticker. Nobody placed: the race, and that no
// one did.
const winner = (c: Canvas, room: Room, race: RaceSummary | undefined): Child => {
  const first = race ? placed(race).find((s) => s.rank === 1) : undefined;
  if (!race || !first) {
    return box(
      { width: room.w, height: room.h, flexDirection: "column", alignItems: "center", justifyContent: "center", gap: c.u * 2, color: c.p.muted, fontSize: c.u * 3.2 },
      race ? box({ fontFamily: "Display", fontWeight: 600, fontSize: c.u * 6, color: c.p.ink }, raceName(race.title)) : null,
      box({}, race ? "No one placed." : "The first race opens soon."),
    );
  }
  const wide = room.w > room.h * 1.5;
  const money = race.final && race.prizes[0] ? prize(race.prizes[0]) : undefined;
  const ret = pct(first.returnPct);
  const nameMax = c.u * (wide ? 6.4 : 7.4);
  const stickerS = c.u * (wide ? 15 : 16);
  // Crowned, the robot stands this much taller than itself: the crown over its head and the plate under its foot.
  const tall = 1.33;
  // Wide, the robot takes the height and the words the width it leaves; stacked, the words take their height (the
  // race, the name, the return and the sticker) and the robot what is left. The return is no wider than the words'
  // column leaves it beside the sticker.
  const side = Math.min((room.h * 0.9) / tall, room.w * 0.28, c.u * 40);
  const column = wide ? room.w - side * 1.6 : room.w;
  const retS = Math.min(c.u * (wide ? 9 : 10), (column - (money ? stickerS + c.u * 3 : 0)) / (ret.length * 0.6));
  const wordsH = c.u * (4.6 + 1.4 * 2 + 0.6) + nameMax * 1.05 + Math.max(retS, money ? stickerS : 0);
  const bot = wide ? side : Math.min((room.h - wordsH - c.u * 4) / tall, room.w * 0.42, c.u * 40);
  const nameS = Math.min(nameMax, (column - c.u * 4) / ems(first.name, "Display"));
  const did = race.final ? `Won ${raceName(race.title)}` : `Led ${raceName(race.title)} at the bell`;
  const words = box(
    { flexDirection: "column", alignItems: wide ? "flex-start" : "center", gap: c.u * 1.4, minWidth: 0 },
    box({ alignItems: "center", gap: c.u * 1.4, fontSize: c.u * 2.8, color: c.p.muted, maxWidth: column }, coin(c, 1, c.u * 4.6), box({ ...ellipsis }, did)),
    box({ fontFamily: "Display", fontWeight: 600, fontSize: nameS, lineHeight: 1.05, letterSpacing: "-0.02em", maxWidth: column, ...ellipsis }, first.name),
    box(
      { alignItems: "center", gap: c.u * 3, marginTop: c.u * 0.6 },
      box({ fontFamily: "Display", fontWeight: 600, fontSize: retS, lineHeight: 1, letterSpacing: "-0.03em", color: tone(c, first.returnPct) }, ret),
      money ? sticker(c, 1, money, stickerS) : null,
    ),
  );
  const figure = crowned(c, first.address, bot);
  return wide
    ? box({ width: room.w, height: room.h, alignItems: "center", justifyContent: "center", gap: bot * 0.5 }, figure, words)
    : box({ width: room.w, height: room.h, flexDirection: "column", alignItems: "center", justifyContent: "center", gap: c.u * 4 }, figure, words);
};

/**
 * The status pill: how many are live, else when the next one starts, else the latest result's state (as a race's own),
 * else that the first race is coming.
 */
const status = (open: readonly RaceSummary[], latest: RaceSummary | undefined, now: number): { status: string } => {
  const live = open.filter((r) => r.phase === "live").length;
  if (live) return { status: `${count(live)} live` };
  const next = open[0];
  if (next) return { status: `Next starts in ${until(Math.max(0, next.startsAt - now))}` };
  return { status: !latest ? "Coming soon" : latest.final ? "Final results" : "At the bell" };
};

/** The share image of the competitions, as elements for the renderer. */
export const competitionsCard = (list: readonly RaceSummary[], now: number, o: Options): Node => {
  const c = canvas(o.size, palette(o.theme, sizes[o.size].w, sizes[o.size].h));
  const races = sortRaces(list);
  const open = races.filter(isOpen);
  const latest = races.find((r) => r.phase === "ended");
  // The line: the page's proof, what the finished prize races paid and the entries every race drew (practice and open
  // races too), as the Competitions page counts them.
  const paid = paidOut(races);
  const entered = races.reduce((sum, r) => sum + r.entrants, 0);
  const line = [paid.length ? `${pool(paid)} paid in SKL` : "Prizes paid in SKL", entered ? counted(entered, "entry", "entries") : null].filter(Boolean).join(" · ");
  return frame(
    c,
    { ...status(open, latest, now), title: o.title ?? "Win real prizes", line, stamp: o.stamp ? asOf(now) : undefined },
    (room) => (open.length ? rows(c, room, open, now) : winner(c, room, latest)),
  );
};

/** The route (pages/competitions/share.svg and share.png): every race from the API, drawn and cached for five minutes. */
export const competitionsImage = (context: APIContext, kind: Kind, query = context.url.searchParams): Promise<Response> =>
  shareImage(context, kind, competitions, (list) => {
    const o = parse(query);
    return { node: competitionsCard(list, nowSeconds(), o), size: o.size, maxAge: 300 };
  });
