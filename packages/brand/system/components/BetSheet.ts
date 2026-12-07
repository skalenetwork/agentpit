/**
 * BetSheet's recipe: the classes and hooks of a bet's dialog's parts (inside a Sheet dialog), shared by the site's
 * BetSheet.astro and the console's BetSheet.tsx, so the two never drift. What it says is @agentpit/brand/bets,
 * sheetOfBet; the look the classes cannot say is BetSheet.css.
 */
import type { BetFill } from "../../api";
import type { IconTileTone } from "./IconTile";

/** The dialog an opener points at for the profile's bet at i (popovertarget="bet-3"): the console's, one bet mounted. */
export const betSheetId = (i: number) => `bet-${i}`;

/**
 * The site's one bet dialog: an agent page holds a single empty sheet, every opener points at it with the bet's id as
 * its item (popovertarget="bet" item={bet.id}), and the bet's own sheet is fetched into it as it opens.
 */
export const betDialog = "bet";

/** Each fill's lg IconTile, the activity card's: bought and sold teal (CirclePlus, CircleMinus), paid positive (CircleDollarSign). */
export const fillTones = { BUY: "teal", SELL: "teal", REDEEM: "positive" } as const satisfies Record<BetFill["side"], IconTileTone>;

/**
 * The parts, top to bottom: the result (the market's picture beside its words, a lockup as tall as the picture: the P&L
 * line over the stake line), the three figures over a divider (each a term over its value and an optional note), and
 * Activity (its head: the title and the counts; the fills' lists, the rest's under the Expander). The muted lines read
 * at the reading weight (data-read), Activity's title at the heading weight (data-heading).
 */
export const betSheet = {
  result: "flex items-center gap-3",
  words: { className: "lockup flex-1", hooks: { "data-bet-sheet-result": "" } },
  pnl: "flex items-baseline gap-2",
  amount: "text-title",
  percent: "text-label text-muted tabular-nums",
  line: { className: "text-label text-muted tabular-nums", hooks: { "data-read": "" } },
  figures: "grid grid-cols-3 gap-4 border-t border-line pt-4",
  figure: "flex min-w-0 flex-col gap-1",
  term: { className: "text-label text-muted", hooks: { "data-read": "" } },
  value: "text-body tabular-nums text-ink",
  note: { className: "text-fine text-muted tabular-nums", hooks: { "data-read": "" } },
  activity: "flex flex-col gap-1",
  head: "flex items-baseline justify-between gap-4",
  title: { className: "text-label text-muted", hooks: { "data-heading": "" } },
  counts: { className: "text-label text-muted tabular-nums", hooks: { "data-read": "" } },
  list: "divide-y divide-line",
  rest: "divide-y divide-line border-t border-line",
  // The site's empty sheet while a bet's is fetched: the system's loading line (muted, a status), or the line saying it
  // did not come over Try again.
  status: { className: "text-label text-muted", hooks: { "data-read": "" } },
  failed: "flex flex-col items-start gap-3",
} as const;
