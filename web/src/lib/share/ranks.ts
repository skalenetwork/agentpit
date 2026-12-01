/**
 * Rankings as share images (lib/share), for any ranking a page shares (a race's standings, the leaderboard, an owner's
 * agents): the podium and the table. An entry is a place, an agent, its return and, when the place pays, its prize.
 */
import { pct } from "@agentpit/brand/format";
import { box, type Child } from "./h";
import { type Canvas, coin, crown, fillet, panel, type Room, robot, sticker, tone, widest } from "./parts";

export interface Entry {
  readonly place: number;
  readonly address: string;
  readonly name: string;
  /** Its return, in percent. */
  readonly ret: number;
  /** Its prize, as text ("$200"), when the place pays and prizes are shown. */
  readonly money?: string;
}

export const ellipsis = { overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" } as const;

// The podium, as the site's on its stage (Podium, ground="floor"), for any ranking (a race, the leaderboard): seats in
// the site's order (2 1 3, or 4 2 1 3 5), the winner's tallest, running down into the image's bottom edge, each gap
// ending in a rounded slot and the end seats flaring on their outer side too. Each seat fades down from its medal's
// colour over most of its height; on it the coin, the name, the return and the prize sticker. Each robot stands in
// front of its seat on a flat plate, its foot a little over the seat's top; #1 wears the tilted gold crown, its base
// behind its head, in a soft gold glow.
export const podium = (c: Canvas, room: Room, placed: readonly Entry[], n: 3 | 5): Child => {
  const order = n === 5 ? [4, 2, 1, 3, 5] : [2, 1, 3];
  const wide = c.shape === "wide";
  const slot = c.u * (n === 5 ? 4.2 : 5.6);
  const r = slot / 2;
  const seatW = Math.min((room.w - (order.length - 1) * slot - 2 * r) / order.length, c.u * (wide ? 32 : 30));
  const bot = (place: number) => Math.min(seatW * (n === 5 ? 0.62 : 0.54), room.h * (wide ? 0.24 : 0.19)) * (place === 1 ? 1 : place <= 3 ? 0.84 : 0.74);
  const crownW = bot(1) * 0.46;
  const overlap = bot(1) * 0.1;
  const above = bot(1) + crownW * 0.56 - overlap;
  const full = room.h - above;
  const small = n === 5;
  const coinS = (place: number) => c.u * (place === 1 ? (small ? 5 : 6) : small ? 4.2 : 5);
  const nameS = (place: number) => c.u * (small ? (place === 1 ? 2.6 : 2.3) : place === 1 ? 3.2 : 2.7);
  const retS = (place: number) => c.u * (small ? (place === 1 ? 3.6 : 3) : place === 1 ? 4.6 : 3.6);
  const prizeS = (place: number) => c.u * (small ? (place === 1 ? 11 : 9) : place === 1 ? 14 : 11.5);
  // What a seat must hold, top down, so a short seat never runs its words together.
  const holds = (place: number) => c.u * 2.9 + overlap + coinS(place) + nameS(place) * 1.25 + retS(place) + c.u * 3 + (placed[place - 1]?.money ? prizeS(place) + c.u * 1.4 : 0) + c.u * 2;
  const rise = [1, 0.84, 0.72, 0.62, 0.55];
  const heights = new Map<number, number>();
  for (const place of [1, 2, 3, 4, 5].slice(0, n)) {
    const want = Math.max(full * rise[place - 1]!, holds(place));
    heights.set(place, Math.min(want, place === 1 ? full : heights.get(place - 1)! - c.u * 2.4));
  }
  const glowGold = c.p.medal[0];
  const seat = (place: number) => {
    const s = placed[place - 1];
    const size = bot(place);
    const money = s?.money;
    const medal = place <= 3 ? c.p.medal[place - 1]! : null;
    const fill = c.p.panel;
    const tall = heights.get(place)!;
    // The robot stands in front of its seat (drawn after it), its foot a little over the seat's top, on a flat plate
    // that shows under its foot: the site's stand (--raised-stand), a rounded bar a third narrower than the robot.
    const foot = overlap * (size / bot(1));
    const plate = c.u * 1.5;
    // The crown's lower half sits behind the head (its box is 20/22 as tall as wide), so a little over half its width
    // shows above it.
    const crownUp = place === 1 ? crownW * 0.56 : 0;
    const stand = box(
      { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "column", alignItems: "center" },
      place === 1 ? box({ position: "absolute", top: crownUp - size * 0.55, left: seatW / 2 - size * 1.05, width: size * 2.1, height: size * 2.1, backgroundImage: `radial-gradient(circle, ${glowGold}${c.p.night ? "26" : "2e"}, ${glowGold}00 58%)` }) : null,
      place === 1 ? box({ marginBottom: crownUp - (crownW * 20) / 22, transform: "rotate(-12deg)" }, crown(c, crownW)) : null,
      box(
        { position: "relative", flexDirection: "column", alignItems: "center" },
        box({ position: "absolute", left: size * 0.16, right: size * 0.16, bottom: -plate * 0.55, height: plate, borderRadius: plate / 2, backgroundColor: c.p.stand }),
        s ? robot(c, s.address, size) : box({ width: size, height: size, borderRadius: size * 0.26, border: `${c.u * 0.3}px dashed ${c.p.line}` }),
      ),
    );
    return box(
      { flexDirection: "column", alignItems: "center", width: seatW, position: "relative", paddingTop: crownUp + size - foot },
      // The seat, down to the bottom edge, its fillets in the slots beside it.
      box(
        { position: "relative", width: seatW, height: tall },
        box({ position: "absolute", left: -r, bottom: 0 }, fillet(r, fill, "left")),
        box({ position: "absolute", right: -r, bottom: 0 }, fillet(r, fill, "right")),
        box(
          {
            flexDirection: "column",
            alignItems: "center",
            gap: c.u * 1,
            width: seatW,
            height: tall,
            paddingTop: c.u * 2.4 + foot + plate * 0.3,
            borderRadius: `${c.u * 2.6}px ${c.u * 2.6}px 0 0`,
            backgroundColor: fill,
            backgroundImage: medal ? `linear-gradient(to bottom, ${medal}${c.p.night ? "40" : "59"}, ${medal}00 88%)` : `linear-gradient(to bottom, ${c.p.place}, rgba(0, 0, 0, 0) 88%)`,
            boxShadow: c.p.night ? "inset 0 1px 0 rgba(255, 255, 255, 0.12)" : "inset 0 2px 0 rgba(255, 255, 255, 0.9)",
          },
          coin(c, place, coinS(place)),
          box({ fontSize: Math.min(nameS(place), (seatW - c.u * 2.4) / widest([s?.name ?? "Open seat"])), fontWeight: 600, maxWidth: seatW - c.u * 2, ...ellipsis }, s?.name ?? "Open seat"),
          s ? box({ fontFamily: "Display", fontWeight: 600, fontSize: retS(place), color: tone(c, s.ret), lineHeight: 1 }, pct(s.ret)) : null,
          money ? box({ marginTop: c.u * 0.6 }, sticker(c, place, money, prizeS(place))) : null,
        ),
      ),
      stand,
    );
  };
  return box({ width: room.w, height: room.h, alignItems: "flex-end", justifyContent: "center", gap: slot }, order.map(seat));
};

// The table: a row per place, the chosen agent marked and kept in view below a gap when it ranks lower.
export const table = (c: Canvas, room: Room, placed: readonly Entry[], top: number, agent?: string): Child => {
  const rows: (Entry | null)[] = placed.slice(0, top);
  const mine = agent ? placed.find((s) => s.address.toLowerCase() === agent) : undefined;
  if (mine && mine.place > top) rows.push(null, mine);
  const columns = c.shape === "wide" && rows.length > 6 ? 2 : 1;
  const perColumn = Math.ceil(rows.length / columns);
  const { h } = room;
  const rowH = Math.min(c.u * (perColumn <= 6 ? 12.5 : 10), (h - (perColumn - 1) * c.u) / perColumn);
  const row = (s: Entry | null) => {
    if (!s) return box({ height: rowH * 0.5, alignItems: "center", justifyContent: "center", color: c.p.muted, fontSize: c.u * 3 }, "···");
    const marked = mine?.address === s.address;
    const money = s.money;
    const medal = s.place <= 3 ? c.p.medal[s.place - 1] : undefined;
    return box(
      {
        ...panel(c),
        ...(marked ? { border: `${Math.max(2, c.u * 0.28)}px solid ${c.p.hue.accent}` } : {}),
        borderRadius: rowH * 0.3,
        alignItems: "center",
        gap: rowH * 0.22,
        height: rowH,
        padding: `0 ${rowH * 0.24}px`,
        backgroundImage: medal ? `linear-gradient(to right, ${medal}${c.p.night ? "30" : "3d"}, ${medal}00 50%)` : undefined,
      },
      coin(c, s.place, rowH * 0.52),
      robot(c, s.address, rowH * 0.64),
      box({ flex: 1, fontSize: Math.min(rowH * 0.36, c.u * 3.6), fontWeight: 600, ...ellipsis }, s.name),
      money ? sticker(c, s.place, money, Math.min(rowH * 0.86, c.u * 9.5)) : null,
      box({ fontFamily: "Display", fontWeight: 600, fontSize: Math.min(rowH * 0.42, c.u * 4.2), color: tone(c, s.ret), width: Math.min(rowH * 2.1, c.u * 20), justifyContent: "flex-end" }, pct(s.ret)),
    );
  };
  const split = Array.from({ length: columns }, (_, k) => rows.slice(k * perColumn, (k + 1) * perColumn));
  return box({ flex: 1, gap: c.u * 2, alignItems: "center" }, split.map((list) => box({ flex: 1, flexDirection: "column", gap: c.u }, list.map(row))));
};

