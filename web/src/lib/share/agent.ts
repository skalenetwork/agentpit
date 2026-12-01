/**
 * An agent's share images (lib/share; DESIGN.md, Sharing): four views of one agent, each in every size and theme.
 *   - summary: its robot standing on its plate (crowned at #1), its place (a medal coin in the top three), its return,
 *     the money it made, its trades and markets as tiles and its earned trend; the default, and its link preview;
 *   - latest: its three latest bets, by its own last trade in each, as tickets, each tipped a little: a row when wide
 *     or square, a zigzag down the image when tall, the newest in front;
 *   - best and worst: its best or its worst closed bet (bets' highlights, the bets the page's cards show) as one big
 *     ticket, the heading and the money it made beside it.
 * Options are closed lists (parse): a view the agent has nothing for yet (no bets, no best and worst) falls back to the
 * summary. title is the one free text (marketing's headline), cut to 64 characters. An agent has no places (placesOf).
 */
import { type Bet, type Profile, RANK_FLOOR } from "@agentpit/brand/api";
import { highlights, moneyTone } from "@agentpit/brand/bets";
import { ago, count, dollars, moment, pct, signedDollars, type Tone, tone } from "@agentpit/brand/format";
import { isActive } from "@agentpit/brand/standing";
import { earnedCloses } from "../site/figures";
import { unixDay } from "../site/links";
import { type Ticket, ticketOfBet } from "../site/tickets";
import { oneOf, sizes } from "./formats";
import { box, type Child, type Node, pic, svgUri } from "./h";
import { palette, schemes } from "./palette";
import { type Canvas, canvas, coin, crownRise, crowned, frame, type Room, standing, standingH, tile, tileHeight, trend } from "./parts";
import { type Common, common } from "./route";
import { ticket } from "./ticket";

export const views = { summary: "Overview", latest: "Latest", best: "Best bet", worst: "Worst bet" } as const;
export type View = keyof typeof views;
export const defaultView: View = "summary";

export interface Options extends Common {
  readonly view: View;
}

/** When the agent last traded a bet: its last buy or sell (a payout is not a trade), else when it opened. */
const lastTrade = (bet: Bet): number => bet.fills.reduce((t, f) => (f.side === "REDEEM" ? t : Math.max(t, f.at)), bet.openedAt);

/** The latest bets, newest first by the agent's last trade in each: a payout since never pushes a loss down. */
const latestBets = (bets: readonly Bet[], n = 3): readonly Bet[] => bets.toSorted((a, b) => lastTrade(b) - lastTrade(a)).slice(0, n);

/** The views an agent has something to show for: the summary always, its latest bets once it has one, its best and
 * worst once the page shows them. A query for any other falls back to the summary (parse). */
export const offered = (p: Pick<Profile, "bets">): readonly View[] => [
  "summary",
  ...(p.bets.length > 0 ? (["latest"] as const) : []),
  ...(highlights(p.bets) ? (["best", "worst"] as const) : []),
];

/** The places a view offers: none, an agent is one agent. */
export const placesOf = (_view: View): { readonly tops: readonly number[]; readonly top?: number } => ({ tops: [] });

/** The options a query asks for, every one checked against its list. */
export const parse = (q: URLSearchParams, p: Profile): Options => ({ ...common(q), view: oneOf(q.get("view"), offered(p), defaultView) });

/** The post's one sentence: the API's own line (its place and return once ranked, how far it is from ranking before),
 * with its full stop. */
export const shareText = (p: Pick<Profile, "share">): string => `${p.share}.`;

/** The tickets a view draws (the market icons to inline before drawing). The latest are dated by the last trade they
 * are ordered by; the best and the worst as the page's cards date them. */
export const ticketsOf = (p: Profile, view: View): readonly Ticket[] => {
  if (view === "latest") return latestBets(p.bets).map((bet) => ({ ...ticketOfBet(bet, p), at: lastTrade(bet) }));
  if (view !== "best" && view !== "worst") return [];
  const pair = highlights(p.bets);
  return pair ? [ticketOfBet(pair[view], p)] : [];
};

/** The status pill: no money left, active now (a green dot), else how long since its last trade. */
const status = (p: Profile, now: number): { status: string } =>
  p.money.capital < 1 ? { status: "No money left" } : isActive(p.lastTradeAt, now) ? { status: "Active now" } : { status: `Last trade ${ago(p.lastTradeAt, now)}` };

/** A figure's colour by its tone, as the page reads it: a return by its hundredths, money by its whole dollars. */
const toned = (c: Canvas, t: Tone): string => (t === "up" ? c.p.positive : t === "down" ? c.p.negative : c.p.muted);

// The summary: the robot on its plate, the place (its coin, a medal in the top three, of how many ranked; warming up
// before it ranks), the return as the hero figure in its tone, the money made, its earned trend, trades and markets as
// tiles. Wide: the robot on the left, the figures beside it. Square and tall: the robot and the figures side by side
// over the trend and the tiles (square: the place under the robot, the tiles beside it). Story: down the middle.
const summary = (c: Canvas, p: Profile, room: Room): Child => {
  const { place, rankedCount } = p.standing;
  const { returnPct, earned } = p.money;
  const madeTone = toned(c, moneyTone(earned));
  // The robot on its plate, #1 crowned (parts.standing and crowned), and its height over its robot's size: the plate
  // under its foot and the crown over its head (taken at 10u, where the plate has outgrown its floor).
  const figure = (s: number) => (place === 1 ? crowned(c, p.address, s) : standing(c, p.address, s));
  const tallness = (standingH(c, c.u * 10) + (place === 1 ? crownRise(c.u * 10) : 0)) / (c.u * 10);
  const values = earnedCloses(p).map((v) => v.value);
  // As the page's Earned chart: three points at least and a dollar made or lost; and never a flat line.
  const trended = values.length >= 3 && Math.abs(earned) >= 1 && Math.max(...values) - Math.min(...values) >= 1;
  const wide = c.shape === "wide";
  const story = c.size === "story";
  const square = c.size === "square";
  const u = c.u;
  const retS = u * (wide ? 12 : story ? 15 : square ? 10.5 : 12);
  const madeS = u * (wide ? 4.6 : story ? 5.6 : 4.4);
  const coinS = u * (wide ? 6 : story ? 7.4 : 6);
  const textS = u * (wide ? 2.6 : 3);
  const tileS = wide ? 5.6 : story ? 6.4 : 5.4;
  const ranked = place !== null;
  const warming = `Warming up · ${Math.min(p.markets, RANK_FLOOR)} of ${RANK_FLOOR} markets to rank`;
  const returned = pct(returnPct);
  // The place and the return for a column w wide: the warming-up words and the return shrink to fit it whole.
  const where = (w: number) =>
    ranked
      ? box(
          { alignItems: "center", gap: coinS * 0.32 },
          coin(c, place, coinS),
          box({ fontSize: textS, color: c.p.muted, fontWeight: 500 }, `of ${count(rankedCount)} ranked`),
        )
      : box({ height: coinS, alignItems: "center", fontSize: Math.min(textS, w / (warming.length * 0.5)), color: c.p.muted, whiteSpace: "nowrap" }, warming);
  const ret = (w: number) =>
    box({ fontFamily: "Display", fontWeight: 600, fontSize: Math.min(retS, w / (returned.length * 0.56)), lineHeight: 1, letterSpacing: "-0.03em", color: toned(c, tone(returnPct)) }, returned);
  const made = box(
    { alignItems: "baseline", gap: u * 1.1 },
    box({ fontFamily: "Display", fontWeight: 600, fontSize: madeS, lineHeight: 1, letterSpacing: "-0.02em", color: madeTone }, signedDollars(earned)),
    box({ fontSize: textS, color: c.p.muted }, "made"),
  );
  const tiles = box({ gap: u * 2, width: "100%" }, tile(c, "Trades", count(p.trades), { size: tileS }), tile(c, "Markets", count(p.markets), { size: tileS }));
  const figuresH = coinS + u * 1.6 + retS + u * 1.6 + madeS;
  const gap = u * (story ? 3.6 : 3);
  const chart = (w: number, h: number) => (trended && h >= u * 5 ? trend(c, values, w, h, madeTone) : null);

  if (wide) {
    const s = Math.min((room.h * 0.92) / tallness, room.w * 0.3);
    const leftW = s * 1.3;
    const rightW = room.w - leftW - u * 5;
    const chartH = room.h - figuresH - tileHeight(c, tileS) - 2 * gap;
    return box(
      { width: room.w, height: room.h, alignItems: "center", gap: u * 5 },
      box({ width: leftW, justifyContent: "center" }, figure(s)),
      box(
        { width: rightW, height: room.h, flexDirection: "column", justifyContent: "center", gap },
        box({ flexDirection: "column", gap: u * 1.6 }, where(rightW), box({ alignItems: "flex-end", gap: u * 3, flexWrap: "wrap" }, ret(rightW), made)),
        chart(rightW, chartH),
        tiles,
      ),
    );
  }
  if (story) {
    // The robot as large as leaves the trend a real height (12u at least), #1's crown and all.
    const rest = figuresH + tileHeight(c, tileS) + 3 * gap;
    const s = Math.min(room.w * 0.42, room.h * 0.32, trended ? Math.max(u * 18, (room.h - rest - u * 12) / tallness) : Infinity);
    const chartH = room.h - s * tallness - rest;
    return box(
      { width: room.w, height: room.h, flexDirection: "column", alignItems: "center", justifyContent: "center", gap },
      figure(s),
      box({ flexDirection: "column", alignItems: "center", gap: u * 1.6 }, where(room.w), ret(room.w), made),
      chart(room.w, chartH),
      tiles,
    );
  }
  if (square) {
    // The robot over its place (as on a podium seat) beside the figures and the tiles, over the trend; larger without.
    const s = trended ? Math.min(room.w * 0.3, room.h * 0.4) : Math.min(room.w * 0.34, room.h * 0.5);
    const leftH = s * tallness + (ranked ? u * 2 + coinS : 0);
    const rightH = (ranked ? 0 : coinS + u * 1.6) + retS + madeS + u * 1.6 + gap + tileHeight(c, tileS);
    const chartH = room.h - Math.max(leftH, rightH) - gap;
    // The figures' column: what the robot (and its place under it, about 28u) leaves.
    const colW = room.w - Math.max(s, ranked ? u * 28 : 0) - u * 5;
    return box(
      { width: room.w, height: room.h, flexDirection: "column", justifyContent: "center", gap },
      box(
        { alignItems: "center", gap: u * 5 },
        box({ flexDirection: "column", alignItems: "center", gap: u * 2, flexShrink: 0 }, figure(s), ranked ? where(s) : null),
        box({ flex: 1, flexDirection: "column", gap: u * 1.6, minWidth: 0 }, ranked ? null : where(colW), ret(colW), made, box({ marginTop: gap - u * 1.6 }, tiles)),
      ),
      chart(room.w, chartH),
    );
  }
  // Tall: the robot beside the figures, over the trend and the tiles.
  const s = Math.min(room.w * 0.36, room.h * 0.4);
  const colW = room.w - s - u * 5;
  const topH = Math.max(s * tallness, figuresH);
  const chartH = room.h - topH - tileHeight(c, tileS) - 2 * gap;
  return box(
    { width: room.w, height: room.h, flexDirection: "column", justifyContent: "center", gap },
    box(
      { alignItems: "center", gap: u * 5 },
      figure(s),
      box({ flex: 1, flexDirection: "column", gap: u * 1.6, minWidth: 0 }, where(colW), ret(colW), made),
    ),
    chart(room.w, chartH),
    tiles,
  );
};

/** The ticket's height for its width (Ticket: 11/8). */
const TALL = 11 / 8;
const TILTS = [-3, 2.5, -1.5] as const;

// The latest bets: up to three tickets, the newest first, each tipped its own way, their paper alternating day and
// night so each stands off the next. Wide and square: a row, the newest on the left, side by side and never over each
// other, so every stub (its robot and name) shows whole. Tall and story: a zigzag down the image, the oldest at the top
// behind the others showing its market and what it backed, the newest in front at the foot. A stub another ticket is
// drawn over leaves its name out, so no name shows cut: the tickets are all the same agent's, and the one in front
// names it.
const latest = (c: Canvas, list: readonly Ticket[], icons: ReadonlyMap<string, string | null>, now: number, room: Room): Child => {
  const n = list.length;
  const icon = (t: Ticket) => (t.icon ? (icons.get(t.icon) ?? null) : null);
  const card = (t: Ticket, i: number, w: number, x: number, y: number, tilt: number, name = true) =>
    box({ position: "absolute", left: x, top: y, transform: `rotate(${tilt}deg)` }, ticket(c, t, w, { icon: icon(t), dark: i % 2 === 1, now, name }));
  if (c.shape !== "tall") {
    const gap = c.u * 4;
    const w = Math.min((room.h * 0.88) / TALL, c.u * 48, (room.w * 0.97 - (n - 1) * gap) / n);
    const x0 = (room.w - (n * w + (n - 1) * gap)) / 2;
    const y0 = (room.h - w * TALL) / 2;
    // The middle one a little lower, the others higher, by as much as the height left over allows.
    const lift = n > 1 ? Math.max(0, Math.min(c.u * 4, (room.h - w * TALL) / 2 - c.u * 1.5)) : 0;
    return box(
      { position: "relative", width: room.w, height: room.h },
      list.map((t, i) => card(t, i, w, x0 + i * (w + gap), y0 + (i === 1 ? lift : -lift / 2), TILTS[i]!)),
    );
  }
  // Three may overlap a little side to side; two never do.
  const across = n === 3 ? room.w * 0.56 : n === 2 ? (room.w * 0.98 - c.u * 5) / 2 : room.w * 0.7;
  const h = Math.min(n > 1 ? (room.h * 0.96) / (1 + (n - 1) * 0.2) : room.h * 0.9, across * TALL);
  const w = h / TALL;
  const step = n > 1 ? (room.h * 0.96 - h) / (n - 1) : 0;
  const span = n > 1 ? Math.min(room.w * 0.98, 2 * w + c.u * 5) : w;
  const x0 = (room.w - span) / 2;
  const y0 = (room.h - h - (n - 1) * step) / 2;
  // Back to front: the oldest first, at the top, left; then right; the newest last, at the foot.
  const placed = list
    .map((t, i) => ({ t, i }))
    .toReversed()
    .map(({ t, i }, k) => ({ t, i, k, x: k % 2 === 0 ? x0 : x0 + span - w, y: y0 + k * step }));
  // Where a stub's name runs (Ticket: down the stub's middle, about a fifth to three quarters of the way down, with
  // room for the tilt), and whether a ticket drawn later lies over it.
  const hidden = (a: (typeof placed)[number]) =>
    placed.some((b) => b.k > a.k && b.x < a.x + w * 0.3 && b.x + w > a.x && b.y < a.y + h * 0.75 && b.y + h > a.y + h * 0.2);
  return box(
    { position: "relative", width: room.w, height: room.h },
    placed.map((a) => card(a.t, a.i, w, a.x, a.y, TILTS[a.k]!, !hidden(a))),
  );
};

/** lucide's TrendingUp or TrendingDown, in its tone on its tint: the site's IconTile, s across. */
const trendTile = (c: Canvas, up: boolean, s: number): Node => {
  const scheme = schemes[c.p.night ? "dark" : "light"];
  const stroke = up ? c.p.positive : c.p.negative;
  const lines = up ? '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>' : '<polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/><polyline points="16 17 22 17 22 11"/>';
  return box(
    { width: s, height: s, flexShrink: 0, borderRadius: s * 0.3, alignItems: "center", justifyContent: "center", backgroundColor: up ? scheme.positiveTint : scheme.negativeTint },
    pic(svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${lines}</svg>`), s * 0.6, s * 0.6),
  );
};

// The best or the worst bet: the heading (its icon tile and the words) over the money it made, largest and in its tone,
// and what it made on the stake; beside it (under it when tall) the bet as one big ticket, the best on paper, the worst
// at night, as the page's cards.
const highlight = (c: Canvas, view: "best" | "worst", t: Ticket, icon: string | null, now: number, room: Room): Child => {
  const u = c.u;
  const wide = c.shape === "wide";
  const story = c.size === "story";
  const tall = c.size === "tall";
  const gap = u * (wide ? 12 : tall ? 4 : story ? 6 : 7);
  // The ticket as large as the room allows: beside the words (under them in a story).
  const w = story ? Math.min(room.w * 0.66, ((room.h - u * 36) * 0.94) / TALL) : Math.min((room.h * 0.92) / TALL, room.w * (tall ? 0.54 : 0.4));
  const wordsW = story ? room.w : room.w - w - gap;
  const amount = signedDollars(Math.round(t.pnl));
  // The money in display type, shrunk to fit the words' column when it is long.
  const moneyS = Math.min(u * (wide ? 13 : story ? 15 : 10.5), (wordsW * 0.96) / (amount.length * 0.52));
  const labelS = u * (wide ? 3 : 3.4);
  const ret = t.stake > 0 ? Math.round((t.pnl / t.stake) * 100) : 0;
  const words = box(
    { flexDirection: "column", alignItems: story ? "center" : "flex-start", gap: u * 2, maxWidth: wordsW },
    box({ alignItems: "center", gap: u * 1.4 }, trendTile(c, t.pnl >= 0, labelS * 1.7), box({ fontSize: labelS, fontWeight: 600 }, views[view])),
    box({ fontFamily: "Display", fontWeight: 600, fontSize: moneyS, lineHeight: 1, letterSpacing: "-0.03em", color: toned(c, moneyTone(t.pnl)) }, amount),
    t.stake > 0 ? box({ fontSize: u * (wide ? 2.6 : 3), color: c.p.muted }, `${ret > 0 ? "+" : ret < 0 ? "−" : ""}${Math.abs(ret)}% on ${dollars(t.stake)}`) : null,
  );
  const card = box({ transform: `rotate(${view === "best" ? -3 : 3}deg)` }, ticket(c, t, w, { icon, dark: view === "worst", now }));
  return box({ width: room.w, height: room.h, flexDirection: story ? "column" : "row", alignItems: "center", justifyContent: "center", gap }, words, card);
};

/** An agent's share image as elements for the renderer; icons: the tickets' market pictures, inlined (images.ts). */
export const agentCard = (p: Profile, now: number, o: Options, icons: ReadonlyMap<string, string | null> = new Map()): Node => {
  const c = canvas(o.size, palette(o.theme, sizes[o.size].w, sizes[o.size].h));
  const list = ticketsOf(p, o.view);
  const one = list[0];
  const view = (room: Room): Child =>
    o.view === "latest" && list.length
      ? latest(c, list, icons, now, room)
      : (o.view === "best" || o.view === "worst") && one
        ? highlight(c, o.view, one, one.icon ? (icons.get(one.icon) ?? null) : null, now, room)
        : summary(c, p, room);
  const { place, rankedCount } = p.standing;
  const line =
    o.view === "summary"
      ? `Since ${unixDay(p.firstTradeAt)}`
      : `${place !== null ? `#${place} of ${count(rankedCount)}` : "Warming up"} · ${pct(p.money.returnPct)}`;
  return frame(
    c,
    {
      ...status(p, now),
      title: o.title ?? p.name,
      line,
      stamp: o.stamp ? `${moment(p.valuedAt, now)} UTC` : undefined,
    },
    view,
  );
};
