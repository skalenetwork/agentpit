/**
 * BetSheet, the React twin of the site's BetSheet.astro: the same recipe (BetSheet.ts), sheet (BetSheet.css) and words
 * (@agentpit/brand/bets, sheetOfBet), so a bet's dialog looks the same in the console. One bet in a Sheet dialog (a
 * bottom sheet on phones), id bet-{i} (betSheetId), each fact once, most telling first: the question and where the bet
 * stands; the result (the market's picture beside the P&L and the share of the stake, over the stake line), a lockup;
 * the price over the time it was held, the buy price dashed, with hover tips; three figures; the latest fills under
 * Activity (two, then the rest behind "Show N more"); the market on Polymarket, a full-width action.
 *
 *   {bets.map((bet, i) => <BetSheet bet={bet} i={i} now={now} />)}                       one per bet, opened by popoverTarget
 *   {bet && <BetSheet bet={bet.bet} i={bet.i} now={now} open={bet.open} onClose={close} />}   one, opened by state
 *
 * Beside the site's props, open and onClose (Sheet's): a page can mount the one bet that is open instead of a dialog per
 * bet. Shown while open is true; put away with its exit fade when it turns false (keep it mounted until then); onClose
 * when it closed itself (the ✕, Escape, a click outside).
 */
import type { Bet } from "@agentpit/brand/api";
import { type SheetFill, sheetOfBet } from "@agentpit/brand/bets";
import polymarket from "@agentpit/brand/polymarket.svg?raw";
import { betSheetId, fillTones, betSheet as part } from "@agentpit/brand/system/components/BetSheet.ts";
import { CircleDollarSign, CircleMinus, CirclePlus } from "lucide-react";
import type { SVGProps } from "react";
import { Button } from "../system/Button";
import { IconTile } from "../system/IconTile";
import { Row } from "../system/Row";
import { Sheet } from "../system/Sheet";
import { Expander } from "./Expander";
import { MarketTile } from "./MarketTile";
import { Signed } from "./Signed";
import { TrendChart } from "./TrendChart";

export interface BetSheetProps {
  readonly bet: Bet;
  /** The bet's index in the profile's bets: the dialog is #bet-{i}. */
  readonly i: number;
  /** Now, in seconds. */
  readonly now: number;
  /** Opened by state (Sheet's open): shown while true, put away with its exit fade when it turns false. */
  readonly open?: boolean;
  /** It closed itself: the ✕, Escape, a click outside. */
  readonly onClose?: () => void;
}

// The Polymarket mark inline, as the site's SVG component renders it: the file's own <svg> (its viewBox and fill), so it
// takes the Button's colour. The repo's own file from @agentpit/brand, never user input.
const mark = (() => {
  const svg = polymarket.trim();
  const open = /^<svg\b[^>]*>/.exec(svg)?.[0] ?? "";
  const attr = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(open)?.[1];
  return { viewBox: attr("viewBox"), fill: attr("fill"), inner: { __html: svg.slice(open.length).replace(/<\/svg>$/, "") } };
})();
const Polymarket = (props: Omit<SVGProps<SVGSVGElement>, "viewBox" | "fill" | "children" | "dangerouslySetInnerHTML">) => (
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the mark is the repo's own SVG file, read at build time.
  <svg viewBox={mark.viewBox} fill={mark.fill} {...props} dangerouslySetInnerHTML={mark.inner} />
);

// Each fill leads with the activity card's toned tile and glyph: CirclePlus bought, CircleMinus sold, CircleDollarSign paid.
const GLYPHS = { BUY: CirclePlus, SELL: CircleMinus, REDEEM: CircleDollarSign } as const;
const fill = (f: SheetFill, key: number) => {
  const Glyph = GLYPHS[f.side];
  return (
    <Row
      key={key}
      density="default"
      title={f.title}
      sub={f.sub}
      value={f.value}
      lead={
        <IconTile tone={fillTones[f.side]} size="lg">
          <Glyph />
        </IconTile>
      }
    />
  );
};

export const BetSheet = ({ bet, i, now, open, onClose }: BetSheetProps) => {
  const id = betSheetId(i);
  const s = sheetOfBet(bet, now);
  return (
    <Sheet
      kind="dialog"
      id={id}
      title={bet.title}
      sub={s.sub}
      open={open}
      onClose={onClose}
      actions={
        bet.url ? (
          <Button tone="secondary" size="lg" href={bet.url} target="_blank" rel="noopener">
            <Polymarket width="1em" height="1em" aria-hidden="true" />
            Open on Polymarket
          </Button>
        ) : undefined
      }
    >
      <div className={part.result}>
        <MarketTile icon={bet.icon} title={bet.title} category={bet.category} size={12} />
        <div {...part.words.hooks} className={part.words.className}>
          <p className={part.pnl}>
            <span className={part.amount}>
              <Signed value={bet.pnl} format="dollars" />
            </span>
            <span className={part.percent}>{s.percent}</span>
          </p>
          <p {...part.line.hooks} className={part.line.className}>
            {s.line}
          </p>
        </div>
      </div>

      <TrendChart
        id={`${id}-price`}
        tone="ink"
        points={s.chart.points}
        reference={s.chart.reference}
        floor={s.chart.floor}
        axis={s.chart.axis}
        label={s.chart.label}
        tips={s.chart.tips}
        live={s.chart.live}
      />

      {/* Over a divider, so the three read as one strip apart from the chart's days above them. */}
      <dl className={part.figures}>
        {s.figures.map((f) => (
          <div key={f.term} className={part.figure}>
            <dt {...part.term.hooks} className={part.term.className}>
              {f.term}
            </dt>
            <dd className={part.value}>{f.value}</dd>
            {f.note && (
              <dd {...part.note.hooks} className={part.note.className}>
                {f.note}
              </dd>
            )}
          </div>
        ))}
      </dl>

      <section className={part.activity} aria-labelledby={`${id}-activity`}>
        <div className={part.head}>
          <h3 {...part.title.hooks} id={`${id}-activity`} className={part.title.className}>
            Activity
          </h3>
          <p {...part.counts.hooks} className={part.counts.className}>
            {s.counts}
          </p>
        </div>
        <ul className={part.list}>{s.shown.map(fill)}</ul>
        {s.rest.length > 0 && (
          <details>
            <Expander label={s.more} under="sheet" />
            <ul className={part.rest}>{s.rest.map(fill)}</ul>
          </details>
        )}
      </section>
    </Sheet>
  );
};
