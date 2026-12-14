/**
 * The parts every share image is built from (lib/share; DESIGN.md, Sharing), so the views only arrange them: the
 * canvas (a size, its unit and its palette), the frame (the logo and a status pill on top, the title and its line,
 * the view, then the site and the stamp at the foot), and the site's own objects redrawn for the renderer: a robot in
 * its 26% tile, a place's coin (the medals lit from above, past them two washes), a prize as its sticker (the shape
 * and tint of PrizeBadge, paper in every theme, with a hard shadow), a return in its tone, #1's crown, and the one
 * panel every tile, row and stage lies on. Beside the parts, the heights they draw at (standingH, crownRise,
 * tileHeight), how wide a text runs (ems) and the one size a set of names shares (widest, fitText), so a view budgets
 * its room without copying a part's geometry or guessing a font. Sizes run on the unit u, a hundredth of the image's
 * shorter side, so a part reads the same in every format.
 */
import logo from "@agentpit/brand/system/logo.svg?raw";
import skale from "@agentpit/brand/system/skale.svg?raw";
import { robot as drawRobot, unmasked } from "../robot";
import { prizeShape, shapes } from "../site/prizes";
import { type Shape, type Size, shapeOf, sizes } from "./formats";
import { box, type Child, type Node, pic, svgUri } from "./h";
import type { Hue, Palette } from "./palette";

export interface Canvas {
  readonly size: Size;
  readonly shape: Shape;
  readonly w: number;
  readonly h: number;
  /** A hundredth of the shorter side. */
  readonly u: number;
  readonly p: Palette;
}

export const canvas = (size: Size, p: Palette): Canvas => {
  const { w, h } = sizes[size];
  return { size, shape: shapeOf(size), w, h, u: Math.min(w, h) / 100, p };
};

// Each ASCII glyph's own advance in Allo's semibold, in ems, from the space to the tilde, sixteen to a row: measured
// through satori on the static cuts in assets/share/fonts, untracked, and rounded up to the hundredth.
const ADVANCE: Readonly<Record<"UI" | "Display", readonly number[]>> = {
  UI: [
    0.25, 0.31, 0.48, 0.68, 0.64, 0.95, 0.69, 0.32, 0.36, 0.36, 0.51, 0.66, 0.31, 0.46, 0.31, 0.4, // space to /
    0.65, 0.42, 0.61, 0.63, 0.66, 0.6, 0.63, 0.57, 0.63, 0.63, 0.31, 0.32, 0.66, 0.66, 0.66, 0.53, // 0 to ?
    1.01, 0.72, 0.65, 0.73, 0.72, 0.61, 0.58, 0.75, 0.74, 0.27, 0.58, 0.69, 0.56, 0.91, 0.75, 0.77, // @ to O
    0.64, 0.77, 0.65, 0.64, 0.65, 0.73, 0.71, 1.01, 0.71, 0.7, 0.64, 0.36, 0.4, 0.36, 0.56, 0.45, // P to _
    0.33, 0.57, 0.62, 0.58, 0.62, 0.59, 0.38, 0.62, 0.61, 0.26, 0.26, 0.56, 0.26, 0.88, 0.61, 0.61, // ` to o
    0.62, 0.62, 0.4, 0.54, 0.37, 0.61, 0.58, 0.83, 0.57, 0.58, 0.56, 0.35, 0.32, 0.35, 0.66, // p to ~
  ],
  Display: [
    0.21, 0.22, 0.39, 0.65, 0.62, 0.84, 0.65, 0.25, 0.3, 0.3, 0.48, 0.62, 0.22, 0.42, 0.22, 0.36, // space to /
    0.62, 0.36, 0.56, 0.59, 0.62, 0.57, 0.58, 0.52, 0.58, 0.58, 0.22, 0.22, 0.62, 0.62, 0.62, 0.53, // 0 to ?
    0.99, 0.67, 0.63, 0.71, 0.68, 0.6, 0.56, 0.73, 0.69, 0.23, 0.54, 0.65, 0.53, 0.86, 0.7, 0.74, // @ to O
    0.61, 0.74, 0.63, 0.62, 0.6, 0.68, 0.66, 0.96, 0.66, 0.65, 0.61, 0.3, 0.36, 0.3, 0.52, 0.44, // P to _
    0.25, 0.52, 0.57, 0.53, 0.57, 0.54, 0.34, 0.57, 0.55, 0.21, 0.21, 0.52, 0.21, 0.84, 0.55, 0.56, // ` to o
    0.57, 0.57, 0.34, 0.48, 0.36, 0.55, 0.52, 0.77, 0.51, 0.52, 0.49, 0.31, 0.28, 0.31, 0.62, // p to ~
  ],
};

/**
 * How wide a text runs in Allo's semibold, in ems: the sum of its glyphs' advances (satori sets no kerning), Display at
 * the titles' tracking (-0.02em a glyph). A no-break space counts as a space and any other character (an accent, an
 * emoji) as a whole em. Each advance is rounded up, so ASCII never runs narrow: on the board's names and the titles it
 * runs about 1% over the drawn width.
 */
export const ems = (text: string, face: "UI" | "Display" = "UI") =>
  [...text].reduce((sum, ch) => {
    const code = ch === " " ? 32 : ch.charCodeAt(0);
    return sum + (code >= 32 && code < 127 ? ADVANCE[face][code - 32]! : 1) - (face === "Display" ? 0.02 : 0);
  }, 0);

/**
 * The frame's measures, so a view knows the room it gets: the padding (a story keeps its top and foot clear for the
 * app's bars), the head (the brand and the site), the title (one line, two when it would not fit, shrunk to fit two)
 * and its line (one line, two when it would not fit), and the gaps between them; body is what is left for the view.
 * On the floor (the podium) there is no padding under the view: it runs to the image's bottom edge.
 */
export const measures = (c: Canvas, title: string, line: string, { floor = false } = {}) => {
  const { u, size, shape, w, h } = c;
  const wide = shape === "wide";
  const padY = size === "story" ? [h * 0.11, floor ? 0 : h * 0.1] : [u * (wide ? 5.5 : 6.5), floor ? 0 : u * (wide ? 5.5 : 6.5)];
  const padX = u * (size === "story" ? 7 : 6.5);
  const head = u * 4.8;
  // The title at its size, shrunk until it fits two lines with a tenth spare (a line breaks between words).
  const room = w - 2 * padX;
  const run = Math.max(ems(title, "Display"), 1);
  const titleSize = Math.min(u * (size === "story" ? 8.6 : size === "tall" ? 7.6 : size === "square" ? 7 : size === "og" ? 7.4 : 6.4), (2 * room) / (run * 1.1));
  const lines = run * titleSize > room ? 2 : 1;
  // The line at its size, on one line when it fits, else on two (a line never shrinks under readable).
  const lineSize = line ? u * (wide ? 2.6 : 3) : 0;
  const lineLines = line && (ems(line, "UI") + 1.6) * lineSize * 1.04 > room ? 2 : 1;
  const titleGap = u * (wide ? 4.2 : 5.4);
  const block = titleSize * 1.05 * lines + (line ? u * 1.6 + lineSize * 1.3 * lineLines : 0);
  const bodyGap = u * (wide ? 3.6 : 5);
  const body = { w: room, h: h - padY[0]! - padY[1]! - head - titleGap - block - bodyGap };
  return { padY, padX, head, titleSize, lines, lineSize, lineLines, titleGap, bodyGap, body };
};
export type Room = { readonly w: number; readonly h: number };

/** A pill on the paper: the status in the frame's corner, a chip of facts. A dot leads it (live), ringed in its glow. */
export const pill = (c: Canvas, words: string, dot?: string): Node =>
  box(
    { alignItems: "center", gap: c.u * 1.1, padding: `${c.u * 0.9}px ${c.u * 1.9}px`, borderRadius: 999, backgroundColor: c.p.panel, border: `${Math.max(1, c.u * 0.12)}px solid ${c.p.line}`, fontSize: c.u * 2.3, fontWeight: 500, color: c.p.ink },
    dot ? box({ width: c.u * 1.1, height: c.u * 1.1, borderRadius: 999, backgroundColor: dot, boxShadow: `0 0 0 ${c.u * 0.45}px ${c.p.line}` }) : null,
    words,
  );

export interface FrameText {
  /** Where the subject stands ("Day 3 of 14", "Final results"), leading the line in ink; left out, the facts lead. */
  readonly status?: string;
  readonly title: string;
  /** The facts after the status (the prize pool, the entrants). */
  readonly line?: string;
  /** When the picture was drawn (or the run it covers), last on the line. */
  readonly stamp?: string;
  /** The view runs to the bottom edge (the podium's seats). */
  readonly floor?: boolean;
}

/**
 * The frame around a view, kept calm so the view leads: one head row (AgentPit and SKALE's wordmark past an ink rule,
 * and the site), the title, and one line under it (the status in ink, then the facts and the stamp, quieter; no
 * dots, no pills); then the view, drawn for the room the frame leaves it. Should the title take fewer lines than
 * measured, the view stays centred in what that frees (on the floor it keeps to the bottom edge).
 */
export const frame = (c: Canvas, text: FrameText, view: (room: Room) => Child): Node => {
  const rest = [text.line, text.stamp].filter(Boolean).join(" · ");
  const words = [text.status, rest].filter(Boolean).join(" · ");
  const m = measures(c, text.title, words, { floor: text.floor });
  const mark = svgUri(logo.replace(/fill="currentColor"/, `fill="${c.p.ink}"`));
  const logoH = c.u * (c.shape === "wide" ? 3.2 : 3.6);
  // SKALE's wordmark beside the logo, past a rule in the logos' ink: AgentPit runs on SKALE.
  const chain = svgUri(skale.replace(/fill="currentColor"/, `fill="${c.p.ink}"`));
  const chainH = logoH * 0.82;
  const brand = box(
    { alignItems: "center", gap: c.u * 2.2 },
    pic(mark, (logoH * 817) / 157, logoH),
    box({ width: Math.max(2, c.u * 0.32), height: logoH * 0.95, borderRadius: 999, backgroundColor: c.p.ink }),
    pic(chain, (chainH * 3709) / 940, chainH),
  );
  return box(
    {
      width: c.w,
      height: c.h,
      flexDirection: "column",
      padding: `${Math.round(m.padY[0]!)}px ${Math.round(m.padX)}px ${Math.round(m.padY[1]!)}px`,
      backgroundColor: c.p.paper,
      color: c.p.ink,
      fontFamily: "UI",
      fontWeight: 500,
    },
    // The sky as a picture under everything (palette, skyOf), not a background: satori's gradients cost resvg dearly.
    pic(c.p.sky, c.w, c.h, { position: "absolute", top: 0, left: 0 }),
    box({ height: m.head, justifyContent: "space-between", alignItems: "center" }, brand, box({ fontSize: c.u * 2.4, fontWeight: 600 }, "agentpit.dev")),
    box(
      { flexDirection: "column", marginTop: m.titleGap, gap: c.u * 1.6 },
      box({ display: "block", fontFamily: "Display", fontWeight: 600, fontSize: m.titleSize, lineHeight: 1.05, letterSpacing: "-0.02em", lineClamp: 2 }, text.title),
      words
        ? box(
            { alignItems: "flex-start", gap: m.lineSize * 0.28, fontSize: m.lineSize, lineHeight: 1.3 },
            text.status ? box({ flexShrink: 0, fontWeight: 600, color: c.p.ink }, text.status) : null,
            rest ? box({ display: "block", lineClamp: 2, flex: 1, minWidth: 0, textAlign: "left", color: c.p.muted }, text.status ? `· ${rest}` : rest) : null,
          )
        : null,
    ),
    box({ width: m.body.w, height: m.body.h, flexGrow: 1, flexDirection: "column", justifyContent: text.floor ? "flex-end" : "center", marginTop: m.bodyGap }, view(m.body)),
  );
};

/** A robot in its 26% tile. */
export const robot = (c: Canvas, address: string, s: number): Node => {
  const art = unmasked(drawRobot(address) ?? "");
  return pic(svgUri(art), s, s, {
    borderRadius: s * 0.26,
    boxShadow: c.p.night ? `0 0 0 ${Math.max(1, s * 0.012)}px rgba(255, 255, 255, 0.1), 0 ${s * 0.06}px ${s * 0.16}px rgba(0, 0, 0, 0.45)` : `0 ${s * 0.04}px ${s * 0.12}px rgba(11, 26, 74, 0.16)`,
  });
};

/** How thick standing's plate is under a robot s across: never thinner than 0.9u. */
const plateOf = (c: Canvas, s: number) => Math.max(c.u * 0.9, s * 0.15);

/** How tall standing draws a robot s across: the robot and the part of its plate that shows under its foot. */
export const standingH = (c: Canvas, s: number) => s + plateOf(c, s) * 0.45;

/** How far crowned's crown rises over the robot's head: the part of it that shows. */
export const crownRise = (s: number) => s * 0.46 * 0.56;

/**
 * A robot standing on its flat plate (the site's --raised-stand, as the podium's): a rounded bar a third narrower than
 * the robot under its foot. On night paper with no seat under it the stand would vanish, so it is two washes there.
 */
export const standing = (c: Canvas, address: string, s: number): Node => {
  const plate = plateOf(c, s);
  return box(
    { position: "relative", flexDirection: "column", alignItems: "center", flexShrink: 0, paddingBottom: standingH(c, s) - s },
    box({ position: "absolute", left: s * 0.16, right: s * 0.16, bottom: 0, height: plate, borderRadius: plate / 2, backgroundColor: c.p.theme === "dark" ? c.p.place : c.p.stand }),
    robot(c, address, s),
  );
};

/** #1 standing: its robot on its plate, the tilted gold crown's lower half behind its head, in a soft gold glow. */
export const crowned = (c: Canvas, address: string, s: number): Node => {
  const crownW = s * 0.46;
  const glow = c.p.medal[0];
  return box(
    { position: "relative", flexDirection: "column", alignItems: "center", flexShrink: 0 },
    box({ position: "absolute", top: crownRise(s) - s * 0.55, left: -s * 0.55, width: s * 2.1, height: s * 2.1, backgroundImage: `radial-gradient(circle, ${glow}${c.p.night ? "26" : "2e"}, ${glow}00 58%)` }),
    box({ marginBottom: crownRise(s) - (crownW * 20) / 22, transform: "rotate(-12deg)" }, crown(c, crownW)),
    standing(c, address, s),
  );
};

/** A place's coin: the medal (lit from above, struck at its foot) for 1 to 3, a wash past them; the numeral in Allo
 * Display. */
export const coin = (c: Canvas, place: number, s: number): Node => {
  const medal = place >= 1 && place <= 3 ? c.p.medal[place - 1] : undefined;
  return box(
    {
      width: s,
      height: s,
      flexShrink: 0,
      borderRadius: 999,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: medal ?? c.p.place,
      backgroundImage: medal ? "radial-gradient(circle at 50% 0%, rgba(255, 255, 255, 0.55), rgba(255, 255, 255, 0) 65%)" : undefined,
      boxShadow: medal ? "inset 0 -2px 0 rgba(11, 26, 74, 0.16)" : undefined,
      color: medal ? c.p.sticker.ink : c.p.ink,
      fontFamily: "Display",
      fontWeight: 600,
      fontSize: s * (String(place).length > 2 ? 0.36 : 0.48),
      lineHeight: 1,
    },
    String(place),
  );
};

/** The prize sticker tones by place, as PrizeBadge. */
const stickerHues: readonly Hue[] = ["amber", "pink", "teal", "accent", "orange"];

/** A paid place's prize as its sticker: PrizeBadge's shape and tint, cut from paper with a hard shadow, a faint holo foil
 * across it and a band of light, the amount alone. */
export const sticker = (c: Canvas, place: number, amount: string, s: number): Node => {
  const shape = shapes[prizeShape(place)];
  const hue = stickerHues[Math.min(Math.max(place, 1), 5) - 1]!;
  const { paper, tint } = c.p.sticker;
  // The holo foil, as PrizeBadge's: the palette's soft tints across the sticker, faint.
  const foil = [tint.amber, tint.pink, tint.violet, tint.accent, tint.teal];
  const art = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 116 116"><defs><clipPath id="c"><path d="${shape.d}"/></clipPath><linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${foil[0]}"/><stop offset="0.25" stop-color="${foil[1]}"/><stop offset="0.5" stop-color="${foil[2]}"/><stop offset="0.75" stop-color="${foil[3]}"/><stop offset="1" stop-color="${foil[4]}"/></linearGradient><linearGradient id="l" x1="0" y1="0" x2="1" y2="0.4"><stop offset="0.36" stop-color="#ffffff" stop-opacity="0"/><stop offset="0.5" stop-color="#ffffff" stop-opacity="0.55"/><stop offset="0.64" stop-color="#ffffff" stop-opacity="0"/></linearGradient></defs><path d="${shape.d}" transform="translate(0 3)" fill="#0b1a4a" fill-opacity="${c.p.night ? 0.45 : 0.14}" stroke="#0b1a4a" stroke-opacity="${c.p.night ? 0.45 : 0.14}" stroke-width="7" stroke-linejoin="round"/><path d="${shape.d}" fill="${paper}" stroke="${paper}" stroke-width="7" stroke-linejoin="round"/><g clip-path="url(#c)"><path d="${shape.d}" fill="${tint[hue]}"/><rect x="-8" y="-8" width="116" height="116" fill="url(#f)" opacity="0.32"/><rect x="-60" y="-10" width="220" height="120" fill="url(#l)"/></g></svg>`;
  const fit = Math.min(28, shape.room / (amount.length * 0.6)) * (s / 116);
  const tilt = place % 2 === 0 ? 3 : -4;
  return box(
    { position: "relative", width: s, height: s, flexShrink: 0, alignItems: "center", justifyContent: "center", transform: `rotate(${tilt}deg)` },
    pic(svgUri(art), s, s, { position: "absolute", top: 0, left: 0 }),
    box({ fontFamily: "Display", fontWeight: 600, fontSize: fit, letterSpacing: "-0.02em", color: c.p.sticker.hue[hue], lineHeight: 1 }, amount),
  );
};

/** A return in its tone (pct already signs it). */
export const tone = (c: Canvas, value: number) => (value > 0 ? c.p.positive : value < 0 ? c.p.negative : c.p.muted);

/** #1's crown: the site's (lucide's Crown, filled with the gold), s wide; the podium tucks its base behind the robot's
 * head. */
export const crown = (c: Canvas, s: number): Node =>
  pic(
    svgUri(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 2 22 20"><g fill="${c.p.medal[0]}" stroke="${c.p.medal[0]}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z"/><path d="M5 21h14"/></g></svg>`,
    ),
    s,
    (s * 20) / 22,
  );

/**
 * Where a seat meets the floor, the gap beside it ends in a rounded slot: a concave fillet, r across, in the seat's
 * fill, on its left or right foot (the site's Podium, ground="floor").
 */
export const fillet = (r: number, fill: string, side: "left" | "right"): Node =>
  pic(
    svgUri(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="${side === "left" ? "M10 0 L10 10 L0 10 A10 10 0 0 0 10 0 Z" : "M0 0 L0 10 L10 10 A10 10 0 0 1 0 0 Z"}" fill="${fill}"/></svg>`,
    ),
    r,
    r,
  );

/** A panel on the paper, the one every tile, row and stage lies on: its fill, edged in a hairline, lit along its top
 * edge. A row sets its own radius after it. */
export const panel = (c: Canvas) => ({
  borderRadius: c.u * 2.4,
  border: `${Math.max(1, c.u * 0.12)}px solid ${c.p.line}`,
  backgroundColor: c.p.panel,
  boxShadow: c.p.night ? "inset 0 1px 0 rgba(255, 255, 255, 0.08)" : "inset 0 1px 0 rgba(255, 255, 255, 0.9)",
});

/** A figure on its tile: muted words over the number in Allo Display, on the panel, in its tone; end pins the figure
 * to the tile's foot (a tile stretched beside something taller). size is the figure's, in u. */
export const tile = (c: Canvas, label: string, value: string, { color, size = 6, end = false }: { color?: string; size?: number; end?: boolean } = {}): Node =>
  box(
    {
      ...panel(c),
      flex: 1,
      flexDirection: "column",
      justifyContent: end ? "space-between" : "flex-start",
      gap: c.u * 0.8,
      padding: `${c.u * 2.2}px ${c.u * 2.6}px`,
      minWidth: 0,
    },
    box({ fontSize: c.u * 2.2, lineHeight: 1.25, color: c.p.muted }, label),
    box({ fontFamily: "Display", fontWeight: 600, fontSize: c.u * size, lineHeight: 1, letterSpacing: "-0.02em", color: color ?? c.p.ink }, value),
  );

/** How tall tile draws for a figure size u high: its padding and hairline, the label, the gap and the figure. */
export const tileHeight = (c: Canvas, size = 6) => c.u * (2 * 2.2 + 2.2 * 1.25 + 0.8 + size) + 2 * Math.max(1, c.u * 0.12);

/** How wide the widest of a set of names runs in Allo UI's semibold, in ems (ems), never under four characters'
 * worth: what every name fit is measured by. */
export const widest = (names: readonly string[]) => Math.max(2.5, ...names.map((n) => ems(n)));

/** The one size every name in a set takes: the widest fitted to w, at most most and never under three quarters of it,
 * so a longer name takes the ellipsis instead of shrinking the rest. */
export const fitText = (names: readonly string[], most: number, w: number) => Math.max(most * 0.75, Math.min(most, w / widest(names)));

/**
 * A series as a line over its fading area (the site's TrendChart, drawn plain): values left to right, w by h, the last
 * point marked. Flat when there is one value or none.
 */
export const trend = (c: Canvas, values: readonly number[], w: number, h: number, color: string): Node => {
  const list = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
  const lo = Math.min(...list);
  const hi = Math.max(...list);
  // The last point's ring (its radius and half its stroke) stays inside the picture.
  const ring = c.u * 1.25;
  const pad = Math.max(c.u * 0.8, ring);
  const x = (i: number) => (i * (w - ring)) / (list.length - 1);
  const y = (v: number) => (hi === lo ? h / 2 : pad + ((hi - v) / (hi - lo)) * (h - 2 * pad));
  const points = list.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`);
  const line = `M${points.join("L")}`;
  const end = list.length - 1;
  const area = `${line}L${x(end).toFixed(1)} ${h}L0 ${h}Z`;
  return pic(
    svgUri(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w.toFixed(0)}" height="${h.toFixed(0)}" viewBox="0 0 ${w.toFixed(0)} ${h.toFixed(0)}"><defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity="0.28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${area}" fill="url(#a)"/><path d="${line}" fill="none" stroke="${color}" stroke-width="${(c.u * 0.55).toFixed(1)}" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(end).toFixed(1)}" cy="${y(list[end]!).toFixed(1)}" r="${(c.u * 1).toFixed(1)}" fill="${color}" stroke="${c.p.paper}" stroke-width="${(c.u * 0.45).toFixed(1)}"/></svg>`,
    ),
    w,
    h,
  );
};
