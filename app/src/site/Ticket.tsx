/**
 * Ticket, the React twin of the site's Ticket.astro: the same recipe (Ticket.ts), sheet (Ticket.css) and face
 * (@agentpit/brand/tickets, ticketFace), so a bet ticket looks the same in the console. One agent's position on one
 * outcome (or one of its own bets, ticketOfBet), 256×352 on paper, lifted, with a torn holographic stub (the robot, the
 * name running down, the SKALE mark) and a body that reads top to bottom: the category and when it was last traded, the
 * market, the side and headline, the ledger, the money it made by its sign, a barcode. Its tone is relative to the
 * page's scheme (dark the opposite one). Under a mouse it rises and tilts toward the pointer (useTilt, the site's
 * tilt.js); still with reduced motion. copy: a repeat, hidden from assistive tech and the tab order. DESIGN.md, Bet
 * tickets.
 *
 *   <Ticket ticket={t} now={now} />                                  a link to the agent's public page on the site
 *   <Ticket ticket={ticketOfBet(bet, agent)} tone="dark" opens={betSheetId(3)} />   a button that opens that bet's dialog
 *   <Ticket ticket={ticketOfBet(bet, agent)} opens={betSheetId(3)} onOpen={() => setBet(3)} />
 *
 * Beside the site's props, onOpen: called as the ticket is pressed, for a page that opens the bet's dialog by state
 * (BetSheet's open, the one open bet mounted); with it, or opens, the ticket is a button. With both, the opener only
 * ever shows the dialog (popoverTargetAction="show"): the state has shown it by the time the press's own toggle runs,
 * which would put it away again. The link goes to the agent's public page on the site (the console's own
 * /agents/<address> is the owner's view), its robot the site's picture.
 */
import { ORIGIN } from "@agentpit/brand/site";
import { ticket as look, type TicketTone, ticketSides } from "@agentpit/brand/system/components/Ticket.ts";
import skaleShort from "@agentpit/brand/system/skale-short.svg?raw";
import { type Ticket as TicketData, ticketFace } from "@agentpit/brand/tickets";
import { type SVGProps, useEffect } from "react";
import { Anchor } from "../system/Anchor";
import { Avatar } from "../system/Avatar";
import { Badge } from "../system/Badge";
import { MarketTile } from "./MarketTile";

export interface TicketProps {
  readonly ticket: TicketData;
  /** light (the default): paper. dark: night, whatever the page's scheme. */
  readonly tone?: TicketTone;
  /** A repeat of a ticket already on the page (a marquee's second lap): hidden from assistive tech and the tab order. */
  readonly copy?: boolean;
  /** Now, in seconds: the page's one now (the time of the render when left out). */
  readonly now?: number;
  /** The id of a dialog the ticket opens (the bet's, betSheetId): it is then a button, not a link to the agent. */
  readonly opens?: string;
  /** Called as the ticket is pressed (a button then): for a dialog mounted only while it is open. */
  readonly onOpen?: () => void;
}

// The SKALE mark inline, as the site's SVG component renders it: the file's own <svg> (its viewBox and fill) carrying the
// part's classes. The repo's own file from @agentpit/brand, never user input.
const skale = (() => {
  const svg = skaleShort.trim();
  const open = /^<svg\b[^>]*>/.exec(svg)?.[0] ?? "";
  const attr = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(open)?.[1];
  return { viewBox: attr("viewBox"), fill: attr("fill"), inner: { __html: svg.slice(open.length).replace(/<\/svg>$/, "") } };
})();
const Skale = (props: Omit<SVGProps<SVGSVGElement>, "viewBox" | "fill" | "children" | "dangerouslySetInnerHTML">) => (
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the mark is the repo's own SVG file, read at build time.
  <svg viewBox={skale.viewBox} fill={skale.fill} {...props} dangerouslySetInnerHTML={skale.inner} />
);

const TILT = "(hover: hover) and (prefers-reduced-motion: no-preference)";
let tilting = false;
/** What leans: the nearest ticket (data-ticket) or sticker (data-lean) holding the node, as tilt.js's closest() finds it. */
const leaner = (node: EventTarget | null) => {
  for (let el = node instanceof Element ? node : null; el; el = el.parentElement) {
    if (el.hasAttribute("data-ticket") || el.hasAttribute("data-lean")) return el instanceof HTMLElement ? el : null;
  }
  return null;
};
/**
 * The tilt, the site's tilt.js: under a mouse or a pen, the ticket (or a sticker's data-lean) the pointer is on leans
 * toward it (--tilt-x and --tilt-y, 0 to 1 across it, and data-tilt, which Ticket.css turns into the lean) and its foil
 * follows; off it, it settles back. One listener for the whole document, added by the first ticket to mount and kept,
 * as the site's one copy a page is.
 */
export const useTilt = () => {
  useEffect(() => {
    if (tilting || !matchMedia(TILT).matches) return;
    tilting = true;
    let current: Element | null = null;
    const settle = () => {
      if (!current) return;
      current.removeAttribute("data-tilt");
      current = null;
    };
    window.addEventListener(
      "pointermove",
      (event) => {
        const ticket = event.pointerType === "touch" ? null : leaner(event.target);
        if (ticket !== current) settle();
        if (!ticket) return;
        current = ticket;
        const box = ticket.getBoundingClientRect();
        ticket.style.setProperty("--tilt-x", Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)).toFixed(3));
        ticket.style.setProperty("--tilt-y", Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)).toFixed(3));
        ticket.setAttribute("data-tilt", "");
      },
      { passive: true },
    );
    document.documentElement.addEventListener("pointerleave", settle);
  }, []);
};

export const Ticket = ({ ticket: t, tone = "light", copy = false, now = Date.now() / 1000, opens, onOpen }: TicketProps) => {
  useTilt();
  // Its words, the headline's fit, when it was last traded and the barcode (ticketFace), then the classes and hooks.
  const face = ticketFace(t, now);
  const part = look({ tone, fit: face.fit, pnl: t.pnl });
  const repeat = { "aria-hidden": copy || undefined, tabIndex: copy ? -1 : undefined };
  const inside = (
    <span {...part.face.hooks} className={part.face.className} aria-hidden="true">
      <span {...part.stub.hooks} className={part.stub.className}>
        <span {...part.foil.hooks} className={part.foil.className} />
        <span className={part.robot}>
          <Avatar kind="tile" src={`${ORIGIN}/agents/${t.agent.toLowerCase()}/avatar.svg`} size={8} />
        </span>
        <span {...part.who.hooks} className={part.who.className}>
          {t.name}
        </span>
        <Skale {...part.skale.hooks} className={part.skale.className} />
      </span>

      <span {...part.body.hooks} className={part.body.className}>
        <span {...part.eyebrow.hooks} className={part.eyebrow.className}>
          <span className={part.category}>{face.category}</span>
          {face.when && <span className={part.when}>{face.when}</span>}
        </span>

        <span {...part.market.hooks} className={part.market.className}>
          <MarketTile icon={t.icon} title={t.market} category={t.category} size={8} />
          <span {...part.marketName.hooks} className={part.marketName.className}>
            {t.market}
          </span>
        </span>

        <span {...part.bet.hooks} className={part.bet.className}>
          {t.side && (
            <span className={part.side}>
              <Badge tone={ticketSides[t.side]}>{t.side}</Badge>
            </span>
          )}
          <span {...part.head.hooks} className={part.head.className}>
            {face.arrow && <span>{face.arrow}</span>}
            {t.head}
          </span>
        </span>

        <span {...part.tally.hooks} className={part.tally.className}>
          <span {...part.ledger.hooks} className={part.ledger.className}>
            <span className={part.entry}>
              <span className={part.key}>Stake</span>
              <span className={part.amount}>{face.stake}</span>
            </span>
            <span className={part.entry}>
              <span className={part.key}>Avg price</span>
              <span className={part.amount}>{face.avg}</span>
            </span>
          </span>
          <span {...part.pnl.hooks} className={part.pnl.className}>
            {face.money}
          </span>
          <svg {...part.barcode.hooks} className={part.barcode.className} viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
            {face.bars.map((b) => (
              <rect key={b.x} x={b.x} width={b.w} height="10" />
            ))}
          </svg>
        </span>
      </span>
    </span>
  );
  // A button that opens the bet's dialog, or a link to the agent.
  return opens !== undefined || onOpen ? (
    <button
      type="button"
      {...part.hooks}
      className={part.className}
      popoverTarget={opens}
      popoverTargetAction={opens !== undefined && onOpen ? "show" : undefined}
      onClick={onOpen}
      aria-label={face.label}
      {...repeat}
    >
      {inside}
    </button>
  ) : (
    <Anchor {...part.hooks} className={part.className} href={`${ORIGIN}/agents/${t.agent}`} aria-label={face.label} {...repeat}>
      {inside}
    </Anchor>
  );
};
