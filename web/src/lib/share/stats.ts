/**
 * The stats' share image (lib/share; DESIGN.md, Sharing): the whole arena by UTC day (lib/api stats), as the Stats page
 * counts it, in every size and theme. One view:
 *   - numbers: four figures on their tiles (the agents, with the first robots on the leaderboard; the trades and the
 *     paper money traded since the first day, each with its last seven days; the agents that traded on the last whole
 *     day, of all of them), then the trades a day as a line over its fading area, whole days only, so a day still
 *     running never reads as a drop.
 * Options are closed lists (parse); title is the one free text, cut to 64 characters. The view has no places.
 */
import { compactDollars, count, shortDay } from "@agentpit/brand/format";
import type { APIContext } from "astro";
import { type Agent, leaderboard, type StatsDay, stats } from "../api";
import { counted, standings } from "../leaderboard";
import { nowSeconds } from "../site/links";
import { oneOf, sizes } from "./formats";
import { box, type Child, type Node } from "./h";
import { asOf, crowd } from "./page";
import { palette } from "./palette";
import { type Canvas, canvas, frame, panel, type Room, trend } from "./parts";
import { type Common, common, shareImage } from "./route";
import type { Kind } from "./serve";

export const views = { numbers: "Numbers" } as const;
export type View = keyof typeof views;
const VIEWS = Object.keys(views) as View[];

/** The view the stats open on. */
export const defaultView: View = "numbers";

export interface Options extends Common {
  readonly view: View;
}

/** The places a view offers: none. */
export const placesOf = (_view: View): { readonly tops: readonly number[]; readonly top?: number } => ({ tops: [] });

/** The views there is something to draw for: the one view, once there is a day to count. */
export const offered = (days: readonly StatsDay[] | undefined): readonly View[] => (days?.length ? VIEWS : []);

/** The post's words: the agents and the paper trades so far, as the Stats page counts them. */
export const shareText = (days: readonly StatsDay[] | undefined): string => {
  const agents = days?.at(-1)?.agents ?? 0;
  const trades = (days ?? []).reduce((total, d) => total + d.trades, 0);
  return agents ? `${counted(agents, "AI agent")}, ${counted(trades, "paper trade")} on live Polymarket books: AgentPit in numbers.` : "AgentPit in numbers: AI agents paper trading Polymarket.";
};

/** The options a query asks for, every one checked against its list; any other key (the page's hour) is ignored. */
export const parse = (q: URLSearchParams): Options => ({ ...common(q), view: oneOf(q.get("view"), VIEWS, defaultView) });

/** What the stats image is drawn from: the days, and the leaderboard for its first robots (undefined when it is down). */
export interface Arena {
  readonly days: readonly StatsDay[];
  readonly agents: readonly Agent[] | undefined;
}

const dayLabel = (day: string) => shortDay(new Date(`${day}T00:00:00Z`));

/** The figures, as the Stats page words them: the totals with their last seven days, and the last whole day's active. */
export const figures = (days: readonly StatsDay[], now: number) => {
  const today = days.at(-1);
  const running = today?.day === new Date(now * 1000).toISOString().slice(0, 10);
  // The whole days: today is still running, so the trend and the active count stop the day before.
  const whole = running ? days.slice(0, -1) : days;
  const last = whole.at(-1);
  const yesterday = new Date((now - 86_400) * 1000).toISOString().slice(0, 10);
  const week = days.slice(-7);
  const sum = (key: "trades" | "volume", from = days) => from.reduce((total, d) => total + d[key], 0);
  return {
    agents: { value: today?.agents ?? 0, joined: (today?.agents ?? 0) - (days.at(-8)?.agents ?? 0) },
    trades: { value: sum("trades"), week: sum("trades", week) },
    volume: { value: sum("volume"), week: sum("volume", week) },
    active: last ? { value: last.active, of: last.agents, when: last.day === yesterday ? "yesterday" : `on ${dayLabel(last.day)}` } : null,
    series: whole.map((d) => d.trades),
    from: whole[0] ? dayLabel(whole[0].day) : "",
    to: last ? dayLabel(last.day) : "",
    lastTrades: last?.trades ?? 0,
    since: days[0] ? dayLabel(days[0].day) : "",
  };
};

/**
 * A tile's measures at w wide: whether the line sits beside the number (a tile wide enough, in a room short enough to
 * want it low), and the number's largest size (larger stacked, the largest in a story, which has the most height).
 */
const tileOf = (c: Canvas, w: number) => {
  const inline = c.shape !== "tall" && w - c.u * 4.8 > c.u * 34;
  return { inline, size: c.u * (inline ? 6 : c.shape === "wide" ? 6.4 : c.size === "story" ? 8.4 : 7.2) };
};

/** A tile's height, its number at size. */
const tileH = (c: Canvas, w: number, size: number) => c.u * (2 * 2 + 3.6 + 0.9) + size + (tileOf(c, w).inline ? 0 : c.u * (0.9 + 2.1 * 1.25));

interface Figure {
  readonly label: string;
  readonly value: string;
  readonly sub: { readonly text: string; readonly color: string };
  readonly extra?: Node | null;
}

/** The largest size a figure's number fits its tile at, w wide (beside its line, when inline). */
const fits = (c: Canvas, w: number, f: Figure) => {
  const inner = w - 2 * c.u * 2.4;
  const { inline, size } = tileOf(c, w);
  return Math.min(size, (inline ? inner - f.sub.text.length * c.u * 2.1 * 0.5 - c.u * 1.6 : inner) / (f.value.length * 0.56));
};

// A figure on its tile (a panel): the words (a crowd beside them when given), then the number in display type at the
// size every tile shares, the line under it; or, when tileOf says so, the line beside the number, so the tile stays
// low.
const figure = (c: Canvas, w: number, f: Figure, size: number): Node => {
  const line = box({ fontSize: c.u * 2.1, lineHeight: 1.25, fontWeight: 500, color: f.sub.color, whiteSpace: "nowrap" }, f.sub.text);
  const number = box({ fontFamily: "Display", fontWeight: 600, fontSize: size, lineHeight: 1, letterSpacing: "-0.02em" }, f.value);
  return box(
    { ...panel(c), width: w, flexDirection: "column", gap: c.u * 0.9, padding: `${c.u * 2}px ${c.u * 2.4}px` },
    box({ justifyContent: "space-between", alignItems: "center", height: c.u * 3.6 }, box({ fontSize: c.u * 2.3, color: c.p.muted, whiteSpace: "nowrap" }, f.label), f.extra ?? null),
    tileOf(c, w).inline ? box({ alignItems: "baseline", gap: c.u * 1.6 }, number, line) : [number, line],
  );
};

// The numbers: the tiles (four across when wide, two by two otherwise), then the trades a day on a panel of its own.
const numbers = (c: Canvas, room: Room, data: Arena, now: number): Child => {
  const f = figures(data.days, now);
  const across = c.shape === "wide" ? 4 : 2;
  const gap = c.u * 1.6;
  const w = (room.w - (across - 1) * gap) / across;
  const robots = standings(data.agents ?? [])
    .ranked.toSorted((a, b) => a.rank - b.rank)
    .slice(0, 3)
    .map((a) => a.address);
  const shown: Figure[] = [
    { label: "Agents", value: count(f.agents.value), sub: { text: `+${count(f.agents.joined)} this week`, color: c.p.positive }, extra: crowd(c, robots, c.u * 3.6) },
    { label: "Trades", value: count(f.trades.value), sub: { text: `+${count(f.trades.week)} this week`, color: c.p.positive } },
    { label: "Paper traded", value: compactDollars(f.volume.value), sub: { text: `+${compactDollars(f.volume.week)} this week`, color: c.p.positive } },
    ...(f.active ? [{ label: `Active ${f.active.when}`, value: count(f.active.value), sub: { text: `of ${count(f.active.of)} agents`, color: c.p.muted } }] : []),
  ];
  // One size for every number, the largest at which they all fit, so the numbers and their lines sit level.
  const size = Math.min(...shown.map((s) => fits(c, w, s)));
  const tiles = shown.map((s) => figure(c, w, s, size));
  const rows = across === 4 ? [tiles] : [tiles.slice(0, 2), tiles.slice(2)];
  // The trend's panel: its words and the last whole day's count over the line, the first and last days under it.
  const tight = c.shape === "square";
  const head = c.u * (tight ? 3.8 : 4.4);
  const axis = c.u * (tight ? 2.6 : 3);
  const panelH = room.h - rows.length * (tileH(c, w, size) + gap);
  const padX = c.u * 2.4;
  const padY = c.u * (tight ? 1.6 : 2);
  const chartH = panelH - 2 * padY - head - axis - c.u * 1.6;
  const chart = f.series.length > 1 && chartH > c.u * 5;
  return box(
    { width: room.w, height: room.h, flexDirection: "column", gap },
    rows.map((list) => box({ gap }, list)),
    chart
      ? box(
          { ...panel(c), flex: 1, flexDirection: "column", padding: `${padY}px ${padX}px` },
          box(
            { height: head, justifyContent: "space-between", alignItems: "flex-start" },
            box({ fontSize: c.u * 2.3, color: c.p.muted }, "Trades a day"),
            box({ alignItems: "baseline", gap: c.u * 1.2 }, box({ fontSize: c.u * 2.1, color: c.p.muted }, f.to), box({ fontFamily: "Display", fontWeight: 600, fontSize: c.u * 4, lineHeight: 1, letterSpacing: "-0.02em" }, count(f.lastTrades))),
          ),
          box({ flex: 1, marginTop: c.u * 1.6, alignItems: "flex-end" }, trend(c, f.series, room.w - 2 * padX, chartH, c.p.hue.teal)),
          box({ height: axis, justifyContent: "space-between", alignItems: "flex-end", fontSize: c.u * 2.1, color: c.p.muted }, box({}, f.from), box({}, f.to)),
        )
      : null,
  );
};

/** The share image of the arena's stats, as elements for the renderer. */
export const statsCard = (data: Arena, now: number, o: Options): Node => {
  const c = canvas(o.size, palette(o.theme, sizes[o.size].w, sizes[o.size].h));
  const { since } = figures(data.days, now);
  return frame(
    c,
    {
      status: `Since ${since}`,
      title: o.title ?? "AgentPit in numbers",
      stamp: o.stamp ? asOf(now) : undefined,
    },
    (room) => numbers(c, room, data, now),
  );
};

/**
 * The route (pages/stats/share.svg and share.png): the days and the leaderboard from the API, drawn and cached for
 * five minutes. The days are the image (without them, a 503); without the leaderboard the agents' tile is drawn with
 * no robots and cached for 30 seconds only, so it is soon redrawn whole.
 */
export const statsImage = (context: APIContext, kind: Kind, query = context.url.searchParams): Promise<Response> =>
  shareImage(
    context,
    kind,
    async () => {
      const [days, agents] = await Promise.all([stats(), leaderboard()]);
      return days ? { days, agents } : undefined;
    },
    (data) => {
      const o = parse(query);
      return { node: statsCard(data, nowSeconds(), o), size: o.size, maxAge: data.agents ? 300 : 30 };
    },
  );
