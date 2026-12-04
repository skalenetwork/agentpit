/**
 * An owner's share images (lib/share; DESIGN.md, Sharing): two views of the people behind a team of agents, each in
 * every size and theme.
 *   - summary: the owner's agents standing on their plates, each with its place on the board, beside the return and
 *     the money made across all of them, as tiles; the default and the link preview;
 *   - agents: the owner's ranked agents as the standings, by their place on the board (the top five or ten when there
 *     are more than five); offered only once five or more are ranked (offered), so the standings are more than a thin
 *     band.
 * Options are closed lists (parse); title is the one free text (marketing's headline), cut to 64 characters, and keys
 * it does not know (the link preview's hour) are left alone. The page sets up its studio from views, defaultView,
 * offered, placesOf and shareText; ownerImage is the routes' one answer (pages/owners/[name]/share.svg and share.png).
 */
import type { APIContext } from "astro";
import { pct, shortDay, signedDollars } from "@agentpit/brand/format";
import { site } from "../../content/site";
import { type Agent, type OwnerPage, owner } from "../api";
import { counted } from "../leaderboard";
import { nowSeconds, OWNER } from "../site/links";
import { oneOf, sizes } from "./formats";
import { box, type Child, type Node } from "./h";
import { palette } from "./palette";
import { asOf } from "./page";
import { type Canvas, canvas, coin, crownRise, crowned, fitText, frame, panel, type Room, standing, standingH, tile, tileHeight, tone, widest } from "./parts";
import { type Entry, ellipsis, table } from "./ranks";
import { type Common, common, shareImage } from "./route";
import { gone, type Kind } from "./serve";

export const views = { summary: "Summary", agents: "Agents" } as const;
export type View = keyof typeof views;
const VIEWS = Object.keys(views) as View[];

export interface Options extends Common {
  readonly view: View;
  /** How many of the agents the table shows: 5 or 10. */
  readonly top: 5 | 10;
}

type Placed = Agent & { readonly rank: number };
/** The owner's agents, the ranked by place, then the ones still warming up by return. */
const lineupOf = (page: OwnerPage): readonly Agent[] => page.agents.toSorted((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.returnPct - a.returnPct);
const placedOf = (page: OwnerPage): readonly Placed[] => lineupOf(page).filter((a): a is Placed => a.rank !== null);

/** The view an owner opens on, and its link preview. */
export const defaultView: View = "summary";

/** The views an owner offers: the standings only once five or more of its agents are ranked. The page offers the same. */
export const offered = (page: OwnerPage): readonly View[] => VIEWS.filter((v) => v !== "agents" || placedOf(page).length >= 5);

/** The places a view offers: Top 5 or Top 10 (ten by default) when more than five agents are ranked, else none (all
 * are shown). */
export const placesOf = (view: View, page: OwnerPage): { readonly tops: readonly (5 | 10)[]; readonly top: 5 | 10 } =>
  view === "agents" && placedOf(page).length > 5 ? { tops: [5, 10], top: 10 } : { tops: [], top: 10 };

/** The post's one sentence: how many agents the owner runs and their return, on paper money. */
export const shareText = (page: OwnerPage): string =>
  `${page.name} runs ${counted(page.agents.length, "agent")} on ${site.name} with a ${pct(page.money.returnPct)} return on paper money.`;

/** The options a query asks for, every one checked against its list; any other key (the page's hour) is ignored. */
export const parse = (q: URLSearchParams, page: OwnerPage): Options => {
  const view = oneOf(q.get("view"), offered(page), defaultView);
  const places = placesOf(view, page);
  const top = Number(q.get("top"));
  return { ...common(q), view, top: places.tops.includes(top as 5 | 10) ? (top as 5 | 10) : places.top };
};

// A coin pinned to a robot's corner pokes about a tenth of it over the top, so each row keeps that much more room over
// it.
const POKE = 0.1;
// The lineup's gaps, in units: between robots, between rows, and from a robot to its name.
const GAP_X = 2.4;
const GAP_Y = 2.6;
const UNDER = 1.2;

// The lineup's plan in w by h: at most eight agents, past them a muted count, in as many rows as draws the robots
// biggest (base), then reads the names biggest, every name at one size (names). Once the rows are chosen, a robot held
// back by its slot's width grows toward it as far as the height allows (s); used is the height the lineup then takes.
const plan = (c: Canvas, list: readonly Agent[], w: number, h: number) => {
  const shown = list.slice(0, 8);
  const rest = list.length - shown.length;
  const n = Math.max(shown.length, 1);
  // A figure's height over its robot's: the plate under its foot and, with #1 here, the crown over its head (taken at
  // 10u, where the plate has outgrown its floor).
  const ref = c.u * 10;
  const tall = (standingH(c, ref) + (shown.some((a) => a.rank === 1) ? crownRise(ref) : 0)) / ref;
  // The muted count under the rows: its line and the gap over it.
  const restH = rest > 0 ? c.u * (2.6 * 1.25 + GAP_Y) : 0;
  const layout = (rows: number) => {
    const perRow = Math.ceil(n / rows);
    const slotW = (w - (perRow - 1) * GAP_X * c.u) / perRow;
    const most = c.u * (perRow <= 2 ? 3.4 : perRow <= 3 ? 3 : perRow <= 4 ? 2.6 : 2.3);
    // How big the widest name reads in its slot; past three quarters of the most it takes the ellipsis (fitText).
    const fits = Math.min(most, slotW / widest(shown.map((a) => a.name)));
    const names = fitText(shown.map((a) => a.name), most, slotW);
    // The height the names, the gaps and the count take, and the robots' share of the rest for each unit of s.
    const words = rows * (names * 1.2 + UNDER * c.u) + (rows - 1) * GAP_Y * c.u + restH;
    const per = rows * (tall + POKE) + (rest > 0 ? POKE : 0);
    const fit = Math.min(slotW * 0.78, (h - words) / per, c.u * 30);
    // What a row count is worth: the robots' size first, then how big the names read in their slots.
    return { rows, perRow, slotW, names, words, per, base: Math.max(c.u * 6, fit), worth: fit + fits * 0.4 };
  };
  const best = Array.from({ length: n }, (_, k) => layout(k + 1)).reduce((a, b) => (b.worth > a.worth ? b : a));
  const s = Math.max(c.u * 6, Math.min(best.slotW * 0.92, (h - best.words) / best.per, c.u * 30));
  return { ...best, s, used: best.words + best.per * s, shown, rest };
};

// The lineup: every agent on its plate (#1 crowned), its coin (its place on the board) pinned to the robot's corner
// and its name under it; one still warming up has no place yet, its name muted.
const lineup = (c: Canvas, list: readonly Agent[], w: number, h: number): Child => {
  const { rows, perRow, slotW, names, s, shown, rest } = plan(c, list, w, h);
  const coinS = Math.max(c.u * 3, s * 0.28);
  const member = (a: Agent) =>
    box(
      { width: slotW, flexDirection: "column", alignItems: "center", gap: UNDER * c.u },
      box(
        { position: "relative" },
        a.rank === 1 ? crowned(c, a.address, s) : standing(c, a.address, s),
        // On a ring of paper, so a wash coin past the medals reads over the robot; under a crown, on the robot's corner.
        a.rank === null
          ? null
          : box(
              { position: "absolute", top: (a.rank === 1 ? crownRise(s) : 0) - coinS * 0.32, left: -coinS * 0.32, padding: c.u * 0.35, borderRadius: 999, backgroundColor: c.p.paper },
              coin(c, a.rank, coinS),
            ),
      ),
      box({ fontSize: names, fontWeight: 600, lineHeight: 1.2, color: a.rank === null ? c.p.muted : c.p.ink, maxWidth: slotW, ...ellipsis }, a.name),
    );
  return box(
    { width: w, height: h, flexDirection: "column", alignItems: "center", justifyContent: "center", gap: GAP_Y * c.u + POKE * s },
    Array.from({ length: rows }, (_, r) => box({ gap: GAP_X * c.u, alignItems: "flex-end", justifyContent: "center" }, shown.slice(r * perRow, (r + 1) * perRow).map(member))),
    rest > 0 ? box({ fontSize: c.u * 2.6, color: c.p.muted }, `and ${counted(rest, "more agent")}`) : null,
  );
};

// The summary: the lineup on its stage (a panel, #1's glow kept inside it) and the two figures as tiles at one size,
// fitted to the longer. The tiles stand beside the stage when the image is wide, their figures at the foot, and under
// it when it is tall; a square takes whichever draws the robots clearly bigger, so a big team gets the height. Under
// the stage, a lineup that leaves it height to spare (its robots held back by their slots' width) gives it to the
// figures, up to their tiles' width; the stage keeps the rest, the lineup centred in it.
const summary = (c: Canvas, page: OwnerPage, room: Room): Child => {
  const gap = c.u * 2;
  const pad = c.u * 2.4;
  const list = lineupOf(page);
  const ret = page.money.returnPct;
  const earned = page.money.earned;
  const values = [pct(ret), signedDollars(earned)];
  const most = c.u * (c.shape === "wide" ? 9 : c.size === "story" ? 10 : c.size === "tall" ? 8.4 : 7.6);
  const arrange = (beside: boolean) => {
    const sideW = Math.min(room.w * 0.34, c.u * 52);
    const tileW = beside ? sideW : (room.w - gap) / 2;
    // The figures' one size, in units: the longer fitted to its tile's width inside the padding, at most the size's.
    const fitted = Math.min(...values.map((v) => (tileW - c.u * 5.2) / (v.length * 0.6))) / c.u;
    const size = Math.min(most / c.u, fitted);
    const stageW = beside ? room.w - gap - sideW : room.w;
    if (beside) return { beside, sideW, size, tileH: room.h, stageW, stageH: room.h, base: plan(c, list, stageW - 2 * pad, room.h - 2 * pad).base };
    const first = room.h - gap - tileHeight(c, size);
    const fit = plan(c, list, stageW - 2 * pad, first - 2 * pad);
    const grown = Math.min(fitted, size + Math.max(0, first - 2 * pad - fit.used) / c.u);
    const tileH = tileHeight(c, grown);
    return { beside, sideW, size: grown, tileH, stageW, stageH: room.h - gap - tileH, base: fit.base };
  };
  const [side, under] = [arrange(true), arrange(false)];
  const { beside, sideW, size, tileH, stageW, stageH } = c.shape === "wide" || (c.shape === "square" && side.base > under.base * 1.15) ? side : under;
  const figures = [
    tile(c, "Return", values[0]!, { color: tone(c, ret), size, end: beside }),
    tile(c, "Earned", values[1]!, { color: tone(c, earned), size, end: beside }),
  ];
  const stage = box(
    { ...panel(c), width: stageW, height: stageH, flexShrink: 0, padding: pad, overflow: "hidden" },
    lineup(c, list, stageW - 2 * pad, stageH - 2 * pad),
  );
  return beside
    ? box({ width: room.w, height: room.h, gap }, stage, box({ width: sideW, flexDirection: "column", gap }, figures))
    : box({ width: room.w, height: room.h, flexDirection: "column", gap }, stage, box({ height: tileH, gap }, figures));
};

/** The share image of an owner, as elements for the renderer. */
export const ownerCard = (page: OwnerPage, now: number, o: Options): Node => {
  const c = canvas(o.size, palette(o.theme, sizes[o.size].w, sizes[o.size].h));
  const entries = placedOf(page).map((a): Entry => ({ place: a.rank, address: a.address, name: a.name, ret: a.returnPct }));
  const view = (room: Room) => (o.view === "agents" ? table(c, room, entries, o.top) : summary(c, page, room));
  return frame(
    c,
    {
      status: `Trading since ${shortDay(new Date(page.firstTradeAt * 1000))}`,
      title: o.title ?? page.name,
      line: `${counted(page.agents.length, "agent")} · ${counted(page.trades, "trade")}`,
      stamp: o.stamp ? asOf(now) : undefined,
    },
    view,
  );
};

/** An owner's share image, as SVG or PNG: from the API, drawn as the query asks, cached for five minutes. */
export const ownerImage = (context: APIContext, kind: Kind): Promise<Response> => {
  const name = context.params.name ?? "";
  if (!OWNER.test(name)) return Promise.resolve(gone(404));
  return shareImage(
    context,
    kind,
    () => owner(name),
    (page) => {
      const o = parse(context.url.searchParams, page);
      return { node: ownerCard(page, nowSeconds(), o), size: o.size, maxAge: 300 };
    },
  );
};
