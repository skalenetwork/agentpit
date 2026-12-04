/**
 * A bet as a ticket in a share image (lib/share), the site's Ticket (components/site/Ticket) redrawn for the renderer:
 * w wide and 11/8 as tall, on its paper (light or night), lifted and edged with a hairline. The stub on the left is
 * the holo foil (the palette's tints in a band, by day or night) with the agent's robot at its top, its name running
 * down (shrunk to fit) and the SKALE mark at its foot, both in the day's ink; a dashed seam tears it from the body,
 * which reads top to bottom: the category (shrunk to fit, never cut) and when it was last traded, the market (its
 * picture and name), a dashed tear, the side as a badge when the headline is an outcome and the headline in display
 * type (a window's arrow before it), the ledger (stake, average price), the money it made, largest and by its sign,
 * and a barcode drawn from the bet itself.
 */
import { compactDollars, signedDollars } from "@agentpit/brand/format";
import skaleShort from "@agentpit/brand/system/skale-short.svg?raw";
import { type Ticket, tradedAgo } from "../site/tickets";
import { box, type Node, pic, svgUri } from "./h";
import { schemes } from "./palette";
import { type Canvas, ems, robot } from "./parts";

const money = (v: number) => signedDollars(Math.round(v));

/** The ticket's barcode, from the agent and the market, as the site draws it. */
const barcode = (t: Ticket) => {
  const bars: { x: number; w: number }[] = [];
  const seed = `${t.agent.slice(2)}${t.slug}`;
  for (let x = 0, i = 0; x < 100 && i < seed.length * 4; i++) {
    const code = seed.charCodeAt(i % seed.length) + i;
    const w = (code % 3) + 1;
    if (x + w > 100) break;
    bars.push({ x, w });
    x += w + ((code >> 2) % 2) + 1;
  }
  return bars;
};

/**
 * One ticket, w wide. icon is the market's picture as a data URI (lib/share/images), else a letter tile; dark draws it
 * on night paper. now dates "15 min ago". name: false leaves the agent's name off the stub (its robot stays), for a
 * ticket whose stub another ticket is drawn over.
 */
export const ticket = (
  c: Canvas,
  t: Ticket,
  w: number,
  { icon, dark = false, now, name = true }: { icon?: string | null; dark?: boolean; now?: number; name?: boolean } = {},
): Node => {
  const h = (w * 11) / 8;
  const k = w / 256;
  const { paper, ink, muted, line, positive, negative, positiveTint, negativeTint } = schemes[dark ? "dark" : "light"];
  const { tint, hue } = c.p.sticker;
  const stub = 64 * k;
  const pnlTone = t.pnl > 0 ? positive : t.pnl < 0 ? negative : muted;
  const when = now !== undefined ? tradedAgo(t.at, now) : "";
  const fit = Math.min(30, 210 / Math.max(t.head.length + (t.lean ? 2 : 0), 6)) * k;
  const bars = barcode(t)
    .map((b) => `<rect x="${b.x}" width="${b.w}" height="10" fill="${ink}"/>`)
    .join("");
  const mark = svgUri(skaleShort.replace(/fill="currentColor"/, `fill="${schemes.light.ink}"`));
  const letter = (t.market.trim()[0] ?? "?").toUpperCase();
  // The category is shrunk to fit beside the time rather than cut: the renderer clips a cut box in a tilted ticket by
  // its matrix rounded to two decimals, which shaves the glyphs' tops off a ticket far from the image's corner. The
  // body's text column is 160 wide (at 256).
  const category = t.category ?? "Polymarket";
  const categoryS = Math.min(11 * k, (160 * k - (when ? when.length * 11 * k * 0.56 + 8 * k : 0)) / (category.length * 0.62));
  return box(
    {
      width: w,
      height: h,
      borderRadius: 16 * k,
      backgroundColor: paper,
      border: `${Math.max(1, k)}px solid ${line}`,
      boxShadow: c.p.night ? `0 ${12 * k}px ${28 * k}px rgba(0, 0, 0, 0.5)` : `0 ${1 * k}px ${2 * k}px rgba(11, 26, 74, 0.08), 0 ${12 * k}px ${24 * k}px rgba(11, 26, 74, 0.14)`,
      overflow: "hidden",
      color: ink,
      fontFamily: "UI",
    },
    // The stub: the foil, the robot, the name running down, the SKALE mark.
    box(
      {
        width: stub,
        height: h,
        flexDirection: "column",
        alignItems: "center",
        padding: `${14 * k}px 0 ${12 * k}px`,
        backgroundImage: `linear-gradient(165deg, ${tint.amber}, ${tint.pink} 30%, ${tint.violet} 55%, ${tint.accent} 78%, ${tint.teal})`,
        borderRight: `${Math.max(1, 1.5 * k)}px dashed ${line}`,
      },
      robot(c, t.agent, 32 * k),
      box(
        { flex: 1, width: stub, position: "relative" },
        name
          ? box(
              { position: "absolute", top: h * 0.3, left: stub / 2 - h * 0.25, width: h * 0.5, height: 20 * k, justifyContent: "center", alignItems: "center", transform: "rotate(90deg)", fontSize: 13 * k, fontWeight: 600, color: schemes.light.ink },
              box({ whiteSpace: "nowrap", fontSize: Math.min(13 * k, (h * 0.46) / Math.max(ems(t.name), 0.6)) }, t.name),
            )
          : null,
      ),
      pic(mark, 16 * k * (1080 / 949), 16 * k),
    ),
    // The body.
    box(
      { flex: 1, flexDirection: "column", padding: `${14 * k}px ${16 * k}px ${14 * k}px`, gap: 10 * k, minWidth: 0 },
      box(
        { justifyContent: "space-between", alignItems: "center", gap: 8 * k, height: 11 * k * 1.4, flexShrink: 0, fontSize: 11 * k, lineHeight: 1.4, color: muted },
        box({ fontSize: categoryS, whiteSpace: "nowrap" }, category),
        when ? box({ whiteSpace: "nowrap", flexShrink: 0 }, when) : null,
      ),
      box(
        { alignItems: "center", gap: 8 * k },
        icon
          ? pic(icon, 32 * k, 32 * k, { borderRadius: 32 * k * 0.26, flexShrink: 0 })
          : box({ width: 32 * k, height: 32 * k, flexShrink: 0, borderRadius: 32 * k * 0.26, backgroundColor: tint.accent, color: hue.accent, alignItems: "center", justifyContent: "center", fontWeight: 600, fontSize: 15 * k }, letter),
        box({ display: "block", fontSize: 12 * k, lineHeight: 1.3, fontWeight: 600, lineClamp: 2, flex: 1, minWidth: 0 }, t.market),
      ),
      box({ height: 0, borderTop: `${Math.max(1, k)}px dashed ${line}` }),
      box(
        { flexDirection: "column", gap: 6 * k, flex: 1 },
        t.side
          ? box({ alignSelf: "flex-start", padding: `${2 * k}px ${8 * k}px`, borderRadius: 999, fontSize: 11 * k, fontWeight: 600, backgroundColor: t.side === "Yes" ? positiveTint : negativeTint, color: t.side === "Yes" ? positive : negative }, t.side)
          : null,
        box({ display: "block", fontFamily: "Display", fontWeight: 600, fontSize: fit, lineHeight: 1.1, letterSpacing: "-0.01em", lineClamp: 2 }, `${t.lean === "up" ? "↑ " : t.lean === "down" ? "↓ " : ""}${t.head}`),
      ),
      box(
        { gap: 8 * k },
        box({ flex: 1, flexDirection: "column" }, box({ fontSize: 10 * k, color: muted }, "Stake"), box({ fontSize: 13 * k, fontWeight: 600 }, compactDollars(t.stake))),
        box({ flex: 1, flexDirection: "column" }, box({ fontSize: 10 * k, color: muted }, "Avg price"), box({ fontSize: 13 * k, fontWeight: 600 }, t.avg)),
      ),
      box({ fontFamily: "Display", fontWeight: 600, fontSize: 30 * k, lineHeight: 1, color: pnlTone, letterSpacing: "-0.02em" }, money(t.pnl)),
      pic(svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 10" preserveAspectRatio="none">${bars}</svg>`), w - stub - 32 * k, 18 * k),
    ),
  );
};
