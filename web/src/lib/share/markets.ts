/**
 * The markets' share images (lib/share; DESIGN.md, Sharing): what the agents on AgentPit hold, every market on the
 * markets board's agents view (lib/api marketBoard({ tab: "agents" }), all its pages), ranked by the money in them, in
 * every size and theme.
 *   - tickets: the biggest bets, three to five, each a market's biggest single position (one agent on one outcome, on
 *     one side) as its ticket (lib/site/tickets), the markets taken by it, as many and as large as the room takes, each
 *     at its own small angle, day and night paper alternating along each row and down each column; the default;
 *   - list: the markets the agents hold the most money in, as rows, each with its place's coin, its picture and name,
 *     the robots holding it and the money in it.
 * Options are closed lists (parse); title is the one free text, cut to 64 characters. Neither view has places.
 */
import type { Board, Card } from "@agentpit/brand/api";
import { compactDollars } from "@agentpit/brand/format";
import type { APIContext } from "astro";
import { marketBoard } from "../api";
import { counted } from "../leaderboard";
import { nowSeconds } from "../site/links";
import { positions, shortTitle, type Ticket } from "../site/tickets";
import { oneOf, sizes } from "./formats";
import { box, type Child, type Node, pic } from "./h";
import { marketIcons } from "./images";
import { asOf, crowd } from "./page";
import { palette } from "./palette";
import { type Canvas, canvas, coin, frame, panel, type Room } from "./parts";
import { ellipsis } from "./ranks";
import { type Common, common, shareImage } from "./route";
import type { Kind } from "./serve";
import { ticket } from "./ticket";

export const views = { tickets: "Biggest bets", list: "Top markets" } as const;
export type View = keyof typeof views;
const VIEWS = Object.keys(views) as View[];

/** The view the markets open on. */
export const defaultView: View = "tickets";

export interface Options extends Common {
  readonly view: View;
}

/** The places a view offers: none, either view draws as many markets as the room takes. */
export const placesOf = (_view: View): { readonly tops: readonly number[]; readonly top?: number } => ({ tops: [] });

/** How many markets the agents hold, from any page of any view of the board (its tabs count every view). */
const heldCount = (board: Pick<Board, "tabs"> | null | undefined) => board?.tabs.find((t) => t.key === "agents")?.count ?? 0;

/** The views there is something to draw for, from the board a markets page has: both once the agents hold a market. */
export const offered = (board: Pick<Board, "tabs"> | null | undefined): readonly View[] => (heldCount(board) ? VIEWS : []);

/** The post's words. */
export const shareText = (board: Pick<Board, "tabs"> | null | undefined): string => {
  const n = heldCount(board);
  return `The biggest paper bets AI agents hold on ${n ? counted(n, "Polymarket market") : "Polymarket"}, live on AgentPit.`;
};

/** The options a query asks for, every one checked against its list; any other key (the page's hour) is ignored. */
export const parse = (q: URLSearchParams): Options => ({ ...common(q), view: oneOf(q.get("view"), VIEWS, defaultView) });

/** What a markets image is drawn from: the board, its markets by the money in them, the biggest bets, the pictures. */
export interface Held {
  readonly board: Board;
  readonly cards: readonly Card[];
  readonly set: readonly Ticket[];
  readonly icons: ReadonlyMap<string, string | null>;
}

/**
 * The five biggest bets on a board: each market's biggest single position as its ticket, the markets ranked by that
 * ticket's own worth, with no cap by agent or category, so the five drawn are the five largest.
 */
export const biggest = (board: Pick<Board, "cards">): readonly Ticket[] =>
  board.cards
    .filter((card) => card.money > 0)
    .flatMap((card) => positions(card).slice(0, 1))
    .toSorted((a, b) => b.value - a.value)
    .slice(0, 5);

/**
 * The board's markets by the money the agents hold in them, and its biggest bets. Only the pictures the view draws are
 * fetched: the list's first eight, else the tickets'.
 */
export const held = async (board: Board, view: View = "tickets"): Promise<Held> => {
  const cards = board.cards.filter((card) => card.money > 0).toSorted((a, b) => b.money - a.money);
  const set = biggest(board);
  const icons = await marketIcons(view === "list" ? cards.slice(0, 8).map((card) => card.icon) : set.map((t) => t.icon));
  return { board, cards, set, icons };
};

/**
 * Every market the agents hold. The agents view comes in pages (the API's BOARD_PAGE, 48) sorted by heat, not money,
 * so every page is read, the rest in parallel after the first, and all must come from one snapshot of the board. The
 * API rebuilds it every 30 seconds, so a read that spans a rebuild is read again, once; a page that does not answer
 * and has no last good copy, or a second read that still does not add up, is undefined (a 503), never a ranking missing a market. A read is kept
 * from the moment it starts, so a preview and its PNG asked for together wait on the one read, and a good read is kept
 * a minute in this isolate, so the studio's previews and the sizes of one share read the board once. A failed read is
 * dropped as soon as it fails.
 */
const readHeld = async (tries = 2): Promise<Board | null | undefined> => {
  const first = await marketBoard({ tab: "agents", q: null, page: 1 });
  if (!first) return first;
  const rest = await Promise.all(Array.from({ length: first.pages - 1 }, (_, k) => marketBoard({ tab: "agents", q: null, page: k + 2 })));
  const pages = [first, ...rest];
  if (!pages.every((b): b is Board => !!b)) return undefined;
  const cards = [...new Map(pages.flatMap((b) => b.cards).map((card) => [card.slug, card])).values()];
  if (pages.every((b) => b.asOf === first.asOf) && cards.length === first.total) return { ...first, cards };
  return tries > 1 ? readHeld(tries - 1) : undefined;
};
let kept: { readonly at: number; readonly board: Promise<Board | null | undefined> } | undefined;
const everyHeld = (): Promise<Board | null | undefined> => {
  if (kept && Date.now() - kept.at < 60_000) return kept.board;
  const entry = { at: Date.now(), board: readHeld() };
  kept = entry;
  void entry.board.then(
    (board) => {
      if (!board && kept === entry) kept = undefined;
    },
    () => {
      if (kept === entry) kept = undefined;
    },
  );
  return entry.board;
};

// The tilts and the small lifts the tickets lie at, in order, so no two neighbours lean the same way.
const TILTS = [-4, 3, -2, 4, -3];
const LIFTS = [0.4, -0.9, 0.7, -0.5, 0.2];

/**
 * Tickets laid out for the room: as many (three to five, at most what there is) and as large as fit, scored so a few
 * large tickets beat many small ones; in rows, each row centred, the last one shorter. Every other ticket, along a row
 * and down a column, takes the other paper: a night ticket on a day picture, a day one on a night picture.
 */
export const spread = (c: Canvas, room: Room, set: readonly Ticket[], icons: ReadonlyMap<string, string | null>, now: number, { most = 5, least = 3 } = {}): Child => {
  const gap = c.u * 3.2;
  let best = { n: 0, cols: 1, w: 0, score: 0 };
  for (let n = Math.min(least, set.length); n <= Math.min(most, set.length); n++) {
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      // A tilted ticket's box is a little larger than the ticket: keep a twentieth spare each way.
      const w = Math.min((room.w - (cols - 1) * gap) / cols, (((room.h - (rows - 1) * gap) / rows) * 8) / 11) * 0.94;
      const score = w * Math.sqrt(n);
      if (score > best.score) best = { n, cols, w, score };
    }
  }
  const { n, cols, w } = best;
  if (!n) return null;
  const night = c.p.theme === "dark";
  const shown = set.slice(0, n);
  const rows = Array.from({ length: Math.ceil(n / cols) }, (_, r) => shown.slice(r * cols, (r + 1) * cols));
  return box(
    { width: room.w, height: room.h, flexDirection: "column", alignItems: "center", justifyContent: "center", gap },
    rows.map((list, r) =>
      box(
        { gap, alignItems: "center", justifyContent: "center" },
        list.map((t, k) => {
          const i = r * cols + k;
          return box(
            { transform: `translateY(${(LIFTS[i]! * c.u * 2).toFixed(1)}px) rotate(${TILTS[i]}deg)` },
            ticket(c, t, w, { icon: t.icon ? icons.get(t.icon) : null, dark: night !== ((r + k) % 2 === 1), now }),
          );
        }),
      ),
    ),
  );
};

/** A market's picture, s across, else its first letter on the accent's tint. */
const icon = (c: Canvas, card: Card, icons: ReadonlyMap<string, string | null>, s: number): Node => {
  const uri = card.icon ? icons.get(card.icon) : null;
  return uri
    ? pic(uri, s, s, { borderRadius: s * 0.26, flexShrink: 0 })
    : box(
        { width: s, height: s, flexShrink: 0, borderRadius: s * 0.26, backgroundColor: c.p.sticker.tint.accent, color: c.p.sticker.hue.accent, alignItems: "center", justifyContent: "center", fontWeight: 600, fontSize: s * 0.46 },
        (card.title.trim()[0] ?? "?").toUpperCase(),
      );
};

// The list: a row per market, as many as the room takes (four to eight): its place's coin, its picture, its name over
// its category and how many agents hold it, the robots holding it, and the money in it in display type.
const list = (c: Canvas, room: Room, cards: readonly Card[], icons: ReadonlyMap<string, string | null>): Child => {
  const gap = c.u * 1.1;
  const n = Math.min(cards.length, Math.max(4, Math.min(8, Math.floor((room.h + gap) / (c.u * 10.5 + gap)))));
  const rowH = Math.min(c.u * 13, (room.h - (n - 1) * gap) / n);
  const pad = rowH * 0.22;
  const inner = rowH * 0.18;
  const coinS = rowH * 0.46;
  const iconS = rowH * 0.64;
  const wide = c.shape === "wide";
  // Wide, the robots holding a market stand in a column of their own; narrower, they lead the line under its name, so
  // the name keeps the room.
  const faces = wide ? 4 : 3;
  const face = rowH * 0.42;
  const crowdW = wide ? face + (faces - 1) * face * 0.72 : 0;
  const moneyW = Math.min(rowH * 1.9, c.u * 16);
  const text = room.w - 2 * pad - coinS - iconS - crowdW - moneyW - (wide ? 4 : 3) * inner;
  const shown = cards.slice(0, n);
  const names = shown.map((card) => shortTitle(card.title));
  // One size for every name: the largest at which they all fit on one line, down to a floor. Narrower, a row takes its
  // name on two lines when that sets them clearly larger (a wrapped line wastes a little, so it counts 85% of the room).
  // Only a name longer still ends in an ellipsis.
  const fit = (lines: number) => Math.min(rowH * 0.3, c.u * 3.4, ...names.map((name) => (lines * text * (lines > 1 ? 0.85 : 1)) / (name.length * 0.52)));
  const one = Math.max(c.u * 2, fit(1));
  const two = Math.min(fit(2), (rowH * 0.78) / (2 * 1.22 + 0.84 * 1.25));
  const lines = !wide && two > one * 1.25 ? 2 : 1;
  const titleS = lines === 2 ? two : one;
  const subS = Math.min(titleS * 0.84, c.u * 2.6);
  return box(
    { width: room.w, height: room.h, flexDirection: "column", justifyContent: "center", gap },
    shown.map((card, i) =>
      box(
        { ...panel(c), borderRadius: rowH * 0.3, alignItems: "center", gap: inner, height: rowH, padding: `0 ${pad}px` },
        coin(c, i + 1, coinS),
        icon(c, card, icons, iconS),
        box(
          { flex: 1, minWidth: 0, flexDirection: "column", justifyContent: "center", gap: rowH * 0.03 },
          lines === 2
            ? box({ display: "block", fontSize: titleS, lineHeight: 1.22, fontWeight: 600, flexShrink: 0, lineClamp: 2 }, names[i]!)
            : box({ fontSize: titleS, lineHeight: 1.25, fontWeight: 600, flexShrink: 0, ...ellipsis }, names[i]!),
          box(
            { alignItems: "center", gap: subS * 0.5, fontSize: subS, lineHeight: 1.25, color: c.p.muted, minWidth: 0, flexShrink: 0 },
            wide ? null : crowd(c, card.agents.slice(0, faces), subS * 1.3),
            box({ ...ellipsis }, [card.category, counted(card.agents.length, "agent")].filter(Boolean).join(" · ")),
          ),
        ),
        wide ? box({ width: crowdW, flexShrink: 0, justifyContent: "flex-end" }, crowd(c, card.agents.slice(0, faces), face)) : null,
        box({ width: moneyW, flexShrink: 0, justifyContent: "flex-end", fontFamily: "Display", fontWeight: 600, fontSize: Math.min(rowH * 0.4, c.u * 4.4), letterSpacing: "-0.02em" }, compactDollars(card.money)),
      ),
    ),
  );
};

const TITLES: Readonly<Record<View, string>> = { tickets: "Their biggest bets", list: "Their top markets" };

/** The share image of the markets agents hold, as elements for the renderer. */
export const marketsCard = (data: Held, now: number, o: Options): Node => {
  const c = canvas(o.size, palette(o.theme, sizes[o.size].w, sizes[o.size].h));
  const view = (room: Room) => (o.view === "list" ? list(c, room, data.cards, data.icons) : spread(c, room, data.set, data.icons, now));
  return frame(
    c,
    {
      title: o.title ?? TITLES[o.view],
      line: `${counted(data.board.total, "market")} held`,
      stamp: o.stamp ? asOf(now) : undefined,
    },
    view,
  );
};

/**
 * The route (pages/markets/share.svg and share.png): every market the agents hold from the API, drawn and cached for
 * five minutes; a 503 while any page of the board does not answer and has no last good copy, or the copies disagree.
 */
export const marketsImage = (context: APIContext, kind: Kind, query = context.url.searchParams): Promise<Response> => {
  const o = parse(query);
  return shareImage(
    context,
    kind,
    async () => {
      const board = await everyHeld();
      return board ? held(board, o.view) : board;
    },
    (data) => ({ node: marketsCard(data, nowSeconds(), o), size: o.size, maxAge: 300 }),
  );
};
