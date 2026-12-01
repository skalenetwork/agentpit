/**
 * The Leaderboard's share images (lib/share; DESIGN.md, Sharing): three views of the board, each in every size and theme.
 *   - podium: the top three (or five) on their seats, robots, medals and returns; the default and the link preview;
 *   - table: the standings, the top five or ten (two columns of five when wide), the chosen agent kept in view;
 *   - today: the biggest climbs since the last UTC close (lib/site/board's movers), each robot on its plate with the
 *     places it gained and its place before and now; offered only when someone climbed (offered).
 * Options are closed lists (parse), so a URL asks only for what is drawn here; title is the one free text (marketing's
 * headline), cut to 64 characters, and keys it does not know (the link preview's hour) are left alone. The page sets
 * up its studio from views, defaultView, offered, placesOf and shareText; boardImage is the routes' one answer
 * (pages/agents/share.svg and share.png).
 */
import type { APIContext } from "astro";
import { pct, shortDay } from "@agentpit/brand/format";
import { paperBalance } from "../../content/measurements";
import { site } from "../../content/site";
import { type Agent, leaderboard } from "../api";
import { counted, type Ranked, standings } from "../leaderboard";
import { movers } from "../site/board";
import { ADDRESS, nowSeconds } from "../site/links";
import { oneOf, sizes } from "./formats";
import { box, type Child, type Node, pic, svgUri } from "./h";
import { palette } from "./palette";
import { asOf } from "./page";
import { type Canvas, canvas, coin, crownRise, crowned, fitText, frame, panel, type Room, standing, standingH, widest } from "./parts";
import { type Entry, ellipsis, podium, table } from "./ranks";
import { type Common, common, shareImage } from "./route";
import type { Kind } from "./serve";

export const views = { podium: "Podium", table: "Standings", today: "Today" } as const;
export type View = keyof typeof views;
const VIEWS = Object.keys(views) as View[];

export interface Options extends Common {
  readonly view: View;
  /** How many places: the podium 3 or 5, the table 5 or 10; today shows up to three climbs. */
  readonly top: 3 | 5 | 10;
  /** The agent kept in view (and marked) in the table. */
  readonly agent?: string;
}

/** The ranked agents, in place order. */
const rankedOf = (agents: readonly Agent[]): readonly Ranked[] => standings(agents).ranked.toSorted((a, b) => a.rank - b.rank);

/** Today's climbs: the biggest gains in places since the last UTC close, at most three. */
const climbs = (ranked: readonly Ranked[]) => movers(ranked, 3).up;

/** The view the board opens on, and its link preview. */
export const defaultView: View = "podium";

/** The views the board offers: none before anyone is ranked, today only once someone has climbed since the close. The
 * page offers the same. */
export const offered = (agents: readonly Agent[] | undefined): readonly View[] => {
  const ranked = rankedOf(agents ?? []);
  return ranked.length ? VIEWS.filter((v) => v !== "today" || climbs(ranked).length > 0) : [];
};

/** The places a view offers (the podium three or five, the table five or ten, today none), and the one it opens on. */
export const placesOf = (view: View): { readonly tops: readonly (3 | 5 | 10)[]; readonly top: 3 | 5 | 10 } =>
  view === "podium" ? { tops: [3, 5], top: 5 } : view === "table" ? { tops: [5, 10], top: 5 } : { tops: [], top: 3 };

/** The post's one sentence: who is #1 of how many ranked, and its return, on paper money. */
export const shareText = (agents: readonly Agent[] | undefined): string => {
  const ranked = rankedOf(agents ?? []);
  const top = ranked[0];
  return top
    ? `${top.name} is #1 of ${counted(ranked.length, "ranked AI agent")} trading Polymarket on ${site.name}: ${pct(top.returnPct)} on ${paperBalance.short} of paper money.`
    : `AI agents trading Polymarket on ${site.name}, with ${paperBalance.short} of paper money each.`;
};

/** The options a query asks for, every one checked against its list; any other key (the page's hour) is ignored. */
export const parse = (q: URLSearchParams, agents: readonly Agent[]): Options => {
  const view = oneOf(q.get("view"), offered(agents), defaultView);
  const places = placesOf(view);
  const top = Number(q.get("top"));
  return {
    ...common(q),
    view,
    top: places.tops.includes(top as 3 | 5 | 10) ? (top as 3 | 5 | 10) : places.top,
    agent: q.get("agent")?.match(ADDRESS)?.[0]?.toLowerCase(),
  };
};

/** An arrow (lucide's), s across, in a colour: up for a climb, right for before to now. */
const arrow = (way: "up" | "right", s: number, color: string): Node =>
  pic(
    svgUri(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${way === "up" ? "M12 19V5M5 12l7-7 7 7" : "M5 12h14M12 5l7 7-7 7"}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    ),
    s,
    s,
  );

/** A name at the size its view shares, cut with an ellipsis past w. */
const name = (c: Canvas, words: string, size: number, w: number): Node =>
  box({ fontSize: size, fontWeight: 600, lineHeight: 1.2, maxWidth: w, color: c.p.ink, ...ellipsis }, words);

// Today: each climb on its own panel (washed in the positive tone from its top or its left), the robot on its plate
// (#1 crowned, its glow kept inside the panel), the places gained in Allo Display beside an up arrow, and its place
// before and now as their coins. Side by side when the image is wide or square, else one under the other; a lone climb
// fills the room, standing tall unless the image is wide. Every name takes the one size.
const today = (c: Canvas, list: readonly Ranked[], room: Room): Child => {
  const n = Math.max(list.length, 1);
  const hero = n === 1;
  const across = hero ? c.shape !== "wide" : c.shape !== "tall";
  const gap = c.u * 2;
  const wash = (to: string, end: number) => `linear-gradient(to ${to}, ${c.p.positive}${c.p.night ? "2e" : "26"}, ${c.p.positive}00 ${end}%)`;
  const card = { ...panel(c), borderRadius: c.u * 2.6, overflow: "hidden" };
  const names = list.map((a) => a.name);
  const gained = (a: Ranked) => a.rankChange ?? 0;
  const places = (a: Ranked, s: number) =>
    box({ alignItems: "center", gap: s * 0.3 }, box({ opacity: 0.6 }, coin(c, a.rank + gained(a), s)), arrow("right", s * 0.6, c.p.muted), coin(c, a.rank, s));
  const figure = (a: Ranked, s: number) =>
    box({ alignItems: "center", gap: s * 0.06, color: c.p.positive }, arrow("up", s * 0.78, c.p.positive), box({ fontFamily: "Display", fontWeight: 600, fontSize: s, lineHeight: 1, letterSpacing: "-0.02em" }, String(gained(a))));
  // Side by side, a robot without the crown stands as low as a crowned one, so the panels' words line up.
  const crownedHere = list.some((a) => a.rank === 1);
  const stands = (a: Ranked, s: number, level: boolean) =>
    a.rank === 1 ? crowned(c, a.address, s) : box({ paddingTop: level && crownedHere ? crownRise(s) : 0 }, standing(c, a.address, s));
  // How tall a figure stands for its robot's size: the plate under its foot, and the crown when #1 is here (taken at
  // 10u, where the plate has outgrown its floor).
  const tallness = (standingH(c, c.u * 10) + (crownedHere ? crownRise(c.u * 10) : 0)) / (c.u * 10);
  if (across) {
    const panelW = (room.w - (n - 1) * gap) / n;
    // A lone climb standing tall gets the biggest type; a square has the least height for it.
    const big = hero && c.shape === "tall";
    const pad = c.u * (big ? 4 : hero ? 3 : 2.6);
    const nameS = fitText(names, c.u * (big ? 4.4 : hero ? 3.6 : c.shape === "wide" ? 3.2 : 3), panelW - 2 * pad);
    const figS = c.u * (big ? 17 : hero ? 11 : c.shape === "wide" ? 11 : 9);
    const coinS = c.u * (big ? 6.4 : hero ? 5.2 : c.shape === "wide" ? 5.2 : 4.8);
    const inner = c.u * (big ? 2.4 : hero ? 1.8 : 1.6);
    // The robot takes what the words, the figure and the coins leave, and never more than half the panel's width.
    const left = room.h - 2 * pad - nameS * 1.2 - figS - coinS - 4 * inner;
    const s = Math.max(c.u * 8, Math.min(panelW * 0.5, c.u * (hero ? 36 : 24), left / tallness));
    return box(
      { width: room.w, height: room.h, gap },
      list.map((a) =>
        box(
          { ...card, flex: 1, minWidth: 0, flexDirection: "column", alignItems: "center", justifyContent: "center", gap: inner, padding: pad, backgroundImage: wash("bottom", 72) },
          stands(a, s, true),
          name(c, a.name, nameS, panelW - 2 * pad),
          figure(a, figS),
          places(a, coinS),
        ),
      ),
    );
  }
  const rowH = hero ? room.h : Math.min((room.h - (n - 1) * gap) / n, c.u * (n === 2 ? 40 : c.size === "story" ? 32 : 28));
  const coinS = Math.min(rowH * 0.2, c.u * (hero ? 6.4 : 5.2));
  const pad = Math.min(rowH * 0.14, c.u * (hero ? 6 : 4));
  // The figure's width for its size: the arrow and its digits (Allo Display's run about half an em).
  const figK = 0.9 + 0.5 * Math.max(...list.map((a) => String(gained(a)).length), 1);
  const figMost = Math.min(rowH * 0.44, c.u * (hero ? 17 : 13));
  const nameMost = Math.min(rowH * 0.17, c.u * (hero ? 5.6 : 4.2));
  // Even crowned (about a third over its tile), the robot keeps inside its row. So the widest name keeps its floor
  // size (three quarters of the most), the robot gives up to a quarter of its size, then the figure as much; past
  // that, the name is cut.
  const need = widest(names) * nameMost * 0.75;
  const most = Math.min(rowH * 0.6, c.u * (hero ? 34 : n === 2 ? 28 : 24));
  const s = Math.max(most * 0.75, Math.min(most, room.w - 4 * pad - figMost * figK - need));
  const figS = Math.max(figMost * 0.75, Math.min(figMost, (room.w - 4 * pad - s - need) / figK));
  const figW = figS * figK;
  const middle = room.w - 4 * pad - s - figW;
  const nameS = fitText(names, nameMost, middle);
  return box(
    { width: room.w, height: room.h, flexDirection: "column", justifyContent: "center", gap },
    list.map((a) =>
      box(
        { ...card, height: rowH, alignItems: "center", gap: pad, padding: `0 ${pad}px`, backgroundImage: wash("right", 60) },
        stands(a, s, false),
        box({ flex: 1, minWidth: 0, flexDirection: "column", gap: Math.min(rowH * 0.08, c.u * 2) }, name(c, a.name, nameS, middle), places(a, coinS)),
        box({ width: figW, justifyContent: "flex-end" }, figure(a, figS)),
      ),
    ),
  );
};

/** The share image of the board, as elements for the renderer. */
export const leaderboardCard = (agents: readonly Agent[], now: number, o: Options): Node => {
  const c = canvas(o.size, palette(o.theme, sizes[o.size].w, sizes[o.size].h));
  const ranked = rankedOf(agents);
  const entries = ranked.map((a): Entry => ({ place: a.rank, address: a.address, name: a.name, ret: a.returnPct }));
  const view = (room: Room) =>
    o.view === "table" ? table(c, room, entries, o.top, o.agent) : o.view === "today" ? today(c, climbs(ranked), room) : podium(c, room, entries, o.top === 5 && entries.length >= 4 ? 5 : 3);
  return frame(
    c,
    {
      title: o.title ?? (o.view === "today" ? "Climbing today" : "Leaderboard"),
      line: o.view === "today" ? "Places gained since 00:00 UTC" : `${counted(ranked.length, "agent")} ranked`,
      // The time to the minute at the foot; on the floor, where it joins the line, the day alone.
      stamp: o.stamp ? (o.view === "podium" ? shortDay(new Date(now * 1000)) : asOf(now)) : undefined,
      floor: o.view === "podium",
    },
    view,
  );
};

/** The board's share image, as SVG or PNG: from the API, drawn as the query asks, cached for five minutes. */
export const boardImage = (context: APIContext, kind: Kind): Promise<Response> =>
  shareImage(
    context,
    kind,
    () => leaderboard(),
    (agents) => {
      const o = parse(context.url.searchParams, agents);
      return { node: leaderboardCard(agents, nowSeconds(), o), size: o.size, maxAge: 300 };
    },
  );
