/**
 * A competition's share images (lib/share; DESIGN.md, Sharing): four views of one race, each in every size and theme.
 *   - podium: the top three (or five) on their seats, robots, medals, returns and prize stickers; the default once a
 *     race has started;
 *   - table: the standings, the top five or ten (two columns of five when wide), the chosen agent kept in view;
 *   - race: how the top changed, the race chart redrawn (lib/site/story's raceLanes: the same lanes and tones);
 *   - join: the prize pool, the prizes by place and the time to the start (or the end), to bring agents in; the default
 *     before a race starts.
 * Options are closed lists (parse), so a URL asks only for what is drawn here; title is the one free text (marketing's
 * headline), cut to 64 characters.
 */
import type { Race, Standing } from "@agentpit/brand/api";
import { count, pool, prize, shortDay, until } from "@agentpit/brand/format";
import { runProgress } from "../site/days";
import { ADDRESS, raceName } from "../site/links";
import { nth, podiumPlaces } from "../site/race";
import { bumpPath, type LaneTone, raceLanes } from "../site/story";
import { oneOf, sizes } from "./formats";
import { type Common, common } from "./route";
import { box, type Child, type Node, pic, svgUri } from "./h";
import { asOf } from "./page";
import { palette } from "./palette";
import { type Canvas, canvas, coin, frame, pill, type Room, robot, sticker } from "./parts";
import { type Entry, ellipsis, podium, table } from "./ranks";

export const views = { podium: "Podium", table: "Standings", race: "The race", join: "Join" } as const;
export type View = keyof typeof views;
const VIEWS = Object.keys(views) as View[];

export interface Options extends Common {
  readonly view: View;
  /** How many places: the podium 3 or 5, the table and the race 5 or 10. */
  readonly top: 3 | 5 | 10;
  /** The agent kept in view (and marked) in the table and the race. */
  readonly agent?: string;
  /** Prize stickers on the podium and the table. */
  readonly prizes: boolean;
}

type Placed = Standing & { rank: number };
const placedOf = (race: Race) => race.standings.filter((s): s is Placed => s.rank !== null).toSorted((a, b) => a.rank - b.rank);

/** The view a race opens on: join before it starts, the podium after. */
export const defaultView = (race: Pick<Race, "phase">): View => (race.phase === "upcoming" || race.phase === "locked" ? "join" : "podium");

/** The places a view offers (the podium three or five, the table and the race five or ten), and the one it opens on. */
export const placesOf = (view: View, race: Pick<Race, "prizes">): { readonly tops: readonly (3 | 5 | 10)[]; readonly top: 3 | 5 | 10 } =>
  view === "podium" ? { tops: [3, 5], top: podiumPlaces(race) } : view === "join" ? { tops: [], top: 5 } : { tops: [5, 10], top: 5 };

/** The options a query asks for, every one checked against its list. */
export const parse = (q: URLSearchParams, race: Race): Options => {
  const view = oneOf(q.get("view"), VIEWS, defaultView(race));
  const places = placesOf(view, race);
  const top = Number(q.get("top"));
  return {
    ...common(q),
    view,
    top: places.tops.includes(top as 3 | 5 | 10) ? (top as 3 | 5 | 10) : places.top,
    agent: q.get("agent")?.match(ADDRESS)?.[0]?.toLowerCase(),
    prizes: q.get("prizes") !== "0",
  };
};

/** A start time, on the hour as races start: "Dec 1, 14:00 UTC". */
const when = (at: number) => {
  const d = new Date(at * 1000);
  return `${shortDay(d)}, ${String(d.getUTCHours()).padStart(2, "0")}:00 UTC`;
};

/** The status pill: the countdown before the start, the day of the run while live, then the result. */
const status = (race: Race, now: number): { status: string } => {
  if (race.phase === "upcoming" || race.phase === "locked") return { status: `Starts in ${until(Math.max(0, race.startsAt - now))}` };
  if (race.phase === "live") return { status: runProgress(race.startsAt, race.endsAt, now).words };
  return { status: race.final ? "Final results" : "At the bell" };
};

/** The foot's stamp: when it starts, while live the time to the minute (as every live picture), then its days. */
const stamp = (race: Race, now: number) =>
  race.phase === "upcoming" || race.phase === "locked"
    ? `Starts ${when(race.startsAt)}`
    : race.phase === "live"
      ? asOf(now)
      : `${shortDay(new Date(race.startsAt * 1000))} to ${shortDay(new Date(race.endsAt * 1000))}`;

const amount = (race: Race, rank: number) => {
  const p = race.prizes.at(rank - 1);
  return p ? prize(p) : undefined;
};

// The race: the race chart redrawn, every lane the same weight, the top five in their series colours, the rest in the
// hairline colour; the places down the left, the lanes still in the top ending on their robots and names.
const raceChart = (c: Canvas, race: Race, o: Options, room: Room): Child => {
  const top = o.top;
  const { steps, time, lanes } = raceLanes(race, o.agent, top);
  const { w, h } = room;
  const left = c.u * 5.6;
  const right = c.shape === "tall" ? c.u * 26 : c.u * 30;
  const dayH = c.u * 4.6;
  const inset = c.u * 1.2;
  const cw = w - left - right;
  const ch = h - dayH - c.u * 1.4;
  const row = ch / top;
  const x = (k: number) => inset + (k * (cw - 2 * inset)) / steps;
  const y = (r: number | null) => (r === null ? ch + row : row * (r - 0.5));
  const colour = (t: LaneTone) => (t === "line" || t === "muted" ? c.p.line : t === "ink" ? c.p.ink : c.p.hue[t]);
  const weight = c.u * 0.55;
  const paths = lanes
    .map((l) => {
      const stroke = colour(l.tone);
      const dots = l.tone === "line" ? "" : l.ranks.map((r, k) => (r === null ? "" : `<circle cx="${x(k).toFixed(1)}" cy="${y(r).toFixed(1)}" r="${(weight * 0.95).toFixed(1)}" fill="${c.p.night ? "#0b1020" : "#ffffff"}" stroke="${stroke}" stroke-width="${(weight * 0.7).toFixed(1)}"/>`)).join("");
      return `<path d="${bumpPath(l.ranks, x, y)}" fill="none" stroke="${stroke}" stroke-width="${weight.toFixed(1)}" stroke-linecap="round"/>${dots}`;
    })
    .join("");
  const art = `<svg xmlns="http://www.w3.org/2000/svg" width="${cw.toFixed(0)}" height="${ch.toFixed(0)}" viewBox="0 0 ${cw.toFixed(0)} ${ch.toFixed(0)}">${paths}</svg>`;
  const ends = lanes.filter((l) => l.end !== null).toSorted((a, b) => a.end! - b.end!);
  const tile = Math.min(row * 0.72, c.u * 5);
  return box(
    { flex: 1, flexDirection: "column" },
    box(
      { position: "relative", height: ch },
      box(
        { position: "absolute", left: 0, top: 0, width: left, height: ch, flexDirection: "column" },
        Array.from({ length: top }, (_, k) => box({ height: row, alignItems: "center" }, coin(c, k + 1, Math.min(row * 0.62, c.u * 4.2)))),
      ),
      box({ position: "absolute", left, top: 0 }, pic(svgUri(art), cw, ch)),
      ends.map((l) =>
        box(
          { position: "absolute", left: left + cw + c.u * 1.6, top: y(l.end) - tile / 2, height: tile, alignItems: "center", gap: c.u * 1.2, width: right - c.u * 1.6 },
          robot(c, l.address, tile),
          box({ fontSize: Math.min(row * 0.4, c.u * 2.6), fontWeight: 600, color: l.tone === "line" ? c.p.muted : c.p.ink, ...ellipsis, maxWidth: right - tile - c.u * 3 }, l.name),
        ),
      ),
    ),
    box(
      { height: dayH, alignItems: "center", justifyContent: "space-between", paddingLeft: left + inset, paddingRight: right + inset, fontSize: c.u * 2.1, color: c.p.muted },
      box({}, shortDay(new Date(time(0) * 1000))),
      box({}, race.final ? "Final" : race.phase === "ended" ? "At the bell" : "Now"),
    ),
  );
};

// Join: the pool, the prizes by place as their stickers, the time to the start (or the end) and the field so far.
// Once a race is over it says what was paid. Nothing on it looks like a button: a picture cannot be pressed.
const join = (c: Canvas, race: Race, now: number, room: Room): Child => {
  const open = race.phase !== "ended";
  const clock = race.phase === "live" ? `Ends in ${until(Math.max(0, race.endsAt - now))}` : `Starts in ${until(Math.max(0, race.startsAt - now))}`;
  const wide = c.shape === "wide";
  const square = c.shape === "square";
  const shown = race.prizes.slice(0, 5);
  // The pool's figure and the stickers by the room the frame leaves: a square has the least height.
  const figureSize = c.u * (wide ? 18 : square ? 14 : 20);
  const big = c.u * (wide ? 17 : square ? 12 : 15);
  const small = c.u * (wide ? 13.5 : square ? 9.5 : 12);
  const stickers = shown.length
    ? box(
        { gap: c.u * (wide ? 1.4 : 1.2), alignItems: "flex-end", flexWrap: "wrap" },
        shown.map((p, i) => box({ flexDirection: "column", alignItems: "center", gap: c.u * 0.6 }, sticker(c, i + 1, prize(p), i === 0 ? big : small), box({ fontSize: c.u * 2.2, color: c.p.muted }, nth(i + 1)))),
      )
    : null;
  // The field: the first robots in, overlapping, beside the count.
  const field = race.standings.slice(0, 6);
  const face = c.u * (wide ? 5.6 : 6);
  const crowd = field.length
    ? box({ alignItems: "center" }, field.map((s, i) => box({ marginLeft: i === 0 ? 0 : -face * 0.28, borderRadius: face * 0.3, border: `${c.u * 0.35}px solid ${c.p.night ? "#0b1020" : "#ffffff"}` }, robot(c, s.address, face))))
    : null;
  const pot = box(
    { flexDirection: "column", gap: c.u * 1.2 },
    box({ fontSize: c.u * 2.8, color: c.p.muted }, race.prizes.length ? (open ? "Prize pool" : "Paid out") : "Practice race"),
    box({ fontFamily: "Display", fontWeight: 600, fontSize: figureSize, lineHeight: 0.95, letterSpacing: "-0.03em" }, race.prizes.length ? pool(race.prizes) : "Free"),
    box({ gap: c.u * 1.4, marginTop: c.u * 1.4, flexWrap: "wrap", alignItems: "center" }, open ? pill(c, clock, c.p.hue.accent) : null, crowd, box({ fontSize: c.u * 2.6, color: c.p.muted }, `${count(race.entrants)} ${race.entrants === 1 ? "agent" : "agents"} ${open ? "in" : "raced"}`)),
  );
  return wide
    ? box({ width: room.w, height: room.h, alignItems: "center", justifyContent: "space-between" }, pot, stickers)
    : box({ width: room.w, height: room.h, flexDirection: "column", justifyContent: "center", gap: c.u * (square ? 5 : 8) }, pot, stickers);
};

/** The share image of a race, as elements for the renderer. */
export const raceCard = (race: Race, now: number, o: Options): Node => {
  const c = canvas(o.size, palette(o.theme, sizes[o.size].w, sizes[o.size].h));
  const entries = placedOf(race).map((s): Entry => ({ place: s.rank, address: s.address, name: s.name, ret: s.returnPct, money: o.prizes ? amount(race, s.rank) : undefined }));
  const view = (room: Room) =>
    o.view === "table" ? table(c, room, entries, o.top, o.agent) : o.view === "race" ? raceChart(c, race, o, room) : o.view === "join" ? join(c, race, now, room) : podium(c, room, entries, o.top === 5 && entries.length >= 4 ? 5 : 3);
  const line = race.prizes.length ? `${pool(race.prizes)} prize pool · ${count(race.entrants)} ${race.entrants === 1 ? "agent" : "agents"}` : `Practice race · ${count(race.entrants)} agents`;
  return frame(
    c,
    {
      ...status(race, now),
      title: o.title ?? raceName(race.title),
      line: o.view === "join" ? undefined : line,
      stamp: o.stamp ? stamp(race, now) : undefined,
      floor: o.view === "podium",
    },
    view,
  );
};
