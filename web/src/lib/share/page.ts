/**
 * The plain pages' link previews (lib/share; DESIGN.md, Sharing), and the few parts the site-wide share images share
 * beyond lib/share/parts. A page card is the frame at the link preview's size: the page's name and its line, and for a
 * body, a calm row of robots standing on their plates, the middle one tallest, drawn from the card's own name so every
 * page has its own row and the same page always the same one. It draws nothing live, so it caches long.
 *   - crowd: the first robots in, overlapping, each ringed in the paper;
 *   - asOf: the stamp of a live picture, to the minute ("Dec 1, 14:05 UTC").
 */
import { shortDay, utcTime } from "@agentpit/brand/format";
import { sizes } from "./formats";
import { box, type Child, type Node } from "./h";
import { palette } from "./palette";
import { canvas, type Canvas, frame, robot, type Room, standing } from "./parts";
import type { Common } from "./route";

/** The first robots in, overlapping a little more than a quarter, each ringed in the paper. */
export const crowd = (c: Canvas, addresses: readonly string[], face: number): Node | null =>
  addresses.length
    ? box(
        { alignItems: "center", flexShrink: 0 },
        addresses.map((a, i) => box({ marginLeft: i === 0 ? 0 : -face * 0.28, borderRadius: face * 0.3, border: `${Math.max(1.5, face * 0.06)}px solid ${c.p.paper}` }, robot(c, a, face))),
      )
    : null;

/** A live picture's stamp, to the minute: "Dec 1, 14:05 UTC". */
export const asOf = (now: number) => {
  const d = new Date(now * 1000);
  return `${shortDay(d)}, ${utcTime(d)}`;
};

/** A robot's address drawn from a word: the same word, the same robot. */
const seeded = (word: string, k: number) => {
  let h = 0x811c9dc5 ^ k;
  let hex = "";
  while (hex.length < 40) {
    for (const ch of `${word}:${k}:${hex.length}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    hex += h.toString(16).padStart(8, "0");
  }
  return `0x${hex.slice(0, 40)}`;
};

// The row: seven robots (five when the room is narrow) on their plates, the middle one tallest, all on one floor.
const row = (c: Canvas, room: Room, name: string): Child => {
  const n = room.w / room.h > 1.6 ? 7 : 5;
  const scale = n === 7 ? [0.56, 0.7, 0.85, 1, 0.85, 0.7, 0.56] : [0.66, 0.83, 1, 0.83, 0.66];
  const gap = 0.2;
  const span = scale.reduce((a, b) => a + b, 0) + gap * (n - 1);
  const s = Math.min(room.w / span, room.h * 0.82, c.u * 34);
  return box(
    { width: room.w, height: room.h, alignItems: "flex-end", justifyContent: "center", gap: s * gap },
    scale.map((k, i) => standing(c, seeded(name, i), s * k)),
  );
};

export interface PageText {
  /** The page's name, the card's title. */
  readonly title: string;
  /** What AgentPit is, under the name, when the page has no line of its own. */
  readonly kicker: string;
  readonly line?: string;
}

/** A page's link preview, as elements for the renderer. */
export const pageCard = (text: PageText, o: Common): Node => {
  const c = canvas(o.size, palette(o.theme, sizes[o.size].w, sizes[o.size].h));
  return frame(c, { status: "Free · paper money", title: o.title ?? text.title, line: text.line ?? text.kicker }, (room) => row(c, room, text.title));
};
