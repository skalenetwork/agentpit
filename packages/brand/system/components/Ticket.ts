/**
 * Ticket's recipe: the classes and hooks of a bet ticket and its parts, shared by the site's Ticket.astro and the
 * console's Ticket.tsx, so the two never drift (DESIGN.md, Bet tickets). What the face says (its words, the headline's
 * fit, the barcode) is @agentpit/brand/tickets, ticketFace; the look the classes cannot say is Ticket.css.
 */
import { tone as signOf } from "../../format";
import type { TicketFit } from "../../tickets";
import type { BadgeTone } from "./Badge";

/** light: the page's own scheme (paper by day). dark: the opposite one (night by day, day paper at night). */
export type TicketTone = "light" | "dark";
export interface TicketLook {
  readonly tone: TicketTone;
  /** The headline's step down for a long word (ticketFit). */
  readonly fit?: TicketFit;
  /** The money it made: its sign colours it. */
  readonly pnl: number;
}

/** The side's Badge, when the headline is an outcome: Yes positive, No negative. */
export const ticketSides = { Yes: "positive", No: "negative" } as const satisfies Record<"Yes" | "No", BadgeTone>;

const signs = { up: "text-positive", down: "text-negative", flat: "text-muted" } as const;

/**
 * The class lists and data hooks: the root (data-ticket, public: tilt.js finds it and the agent page tips it; its tone
 * sets the colour scheme), then every part, top to bottom. The face holds the stub (its foil, the robot's box, the name
 * running down it, the SKALE mark) and the body (the eyebrow's category and time, the market's picture and name, the
 * bet's side box and headline, the tally: the ledger's two entries, each a key over an amount, the money and the
 * barcode). The name and the market's name are headings (data-heading).
 */
export const ticket = ({ tone, fit, pnl }: TicketLook) => ({
  className: "relative block text-body text-ink",
  hooks: { "data-ticket": "", "data-ticket-tone": tone },
  face: { className: "grid h-full", hooks: { "data-ticket-face": "" } },
  stub: { className: "flex flex-col items-center gap-3", hooks: { "data-ticket-stub": "" } },
  foil: { className: "absolute inset-0", hooks: { "data-ticket-foil": "" } },
  robot: "relative flex",
  who: { className: "relative min-h-0 flex-1 truncate text-label", hooks: { "data-ticket-who": "", "data-heading": "" } },
  skale: { className: "relative h-4 w-auto shrink-0", hooks: { "data-ticket-skale": "" } },
  body: { className: "flex min-w-0 flex-col", hooks: { "data-ticket-body": "" } },
  eyebrow: { className: "flex items-center justify-between gap-2 text-fine text-muted", hooks: { "data-ticket-eyebrow": "" } },
  category: "truncate",
  when: "shrink-0",
  market: { className: "flex items-center gap-2 text-fine text-ink", hooks: { "data-ticket-market": "" } },
  marketName: { className: "min-w-0", hooks: { "data-ticket-market-name": "", "data-heading": "" } },
  bet: { className: "flex flex-col gap-2", hooks: { "data-ticket-bet": "" } },
  side: "flex",
  head: { className: "text-ink", hooks: { "data-ticket-head": "", "data-ticket-fit": fit } },
  tally: { className: "flex flex-col gap-2 tabular-nums", hooks: { "data-ticket-tally": "" } },
  ledger: { className: "grid grid-cols-2 gap-2", hooks: { "data-ticket-ledger": "" } },
  entry: "flex flex-col",
  key: "text-fine text-muted",
  amount: "text-label text-ink",
  pnl: { className: signs[signOf(pnl)], hooks: { "data-ticket-pnl": "" } },
  barcode: { className: "block w-full", hooks: { "data-ticket-barcode": "" } },
});
