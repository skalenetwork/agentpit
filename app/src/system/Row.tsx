/**
 * Row, the React twin of the site's Row.astro: the same recipe (Row.ts) and sheet (Row.css), so it looks the same. One
 * line of a list with a single value column (bets, orders, competition entries, facts, settings), always in a
 * <ul className="divide-y divide-line">; several aligned numeric columns are a plain <table>. Rows never fill at rest: a
 * row that links or opens a dialog washes over its area on hover (theme.css, press). A two-line row with a 32px lead is
 * a lockup. DESIGN.md, Row.
 *
 *   <ul className="divide-y divide-line">
 *     <Row density="default" title="Will Bitcoin reach $66,000?" sub="$936 on Yes at 12%" value="+$104" meta="13m"
 *       popoverTarget="bet-3" lead={<MarketTile … size={8} />} />
 *     <Row density="default" title="Will Bitcoin reach $66,000?" sub="Buy 120 Yes at 62%" value="$74" onClick={() => setOpen(4)} />
 *     <Row density="default" title="Kickoff Clash 2" sub="Live · 4d left · #3 of 40"
 *       trail={<Button tone="secondary" size="sm" href="https://agentpit.dev/competitions/2">View</Button>} />
 *     <Row density="figure" title="Cash" value="$83,593" href="#bets" lead={<Wallet />} />
 *   </ul>
 *
 * The site's named slots are props here: lead (a 32px Avatar, a lg IconTile or a MarketTile at 8; a bare lucide glyph
 * in a figure row) and trail (a Badge or Buttons after the value). A row presses by href (Anchor: the router for a path
 * in the console) or as a button that opens a dialog: popoverTarget (a Sheet's id), or onClick for a Sheet the page
 * opens by state (Sheet's open); onClick may ride along with popoverTarget too.
 */
import { type RowDensity, row } from "@agentpit/brand/system/components/Row.ts";
import type { ReactNode } from "react";
import { Anchor } from "./Anchor";

type Base = {
  /**
   * default: 52px rows (72px with a sub; beside a lead the two lines are its 32px, the lockup). dense: 44px rows for
   * facts and settings; without a press the title is the muted key. figure: 64px rows for a few headline figures in a
   * Card, the title as the muted key over the value; with href, a muted → trails it.
   */
  readonly density: RowDensity;
  readonly title: string;
  /** A muted second line, at the reading weight. In a figure row it follows the value on its line instead ("· 9 bets"). */
  readonly sub?: string;
  /** A small muted line under the value, right-aligned, in tabular fine type: an age, "Closes in 14h". Default and dense rows only. */
  readonly meta?: string;
  /** A rank before the lead, in muted tabular figures. */
  readonly rank?: number;
  /** The one value on the right, coloured by its sign: "+4%" positive, "−4%" negative, anything else ink. */
  readonly value?: string;
  /** A muted → at the row's end, where pressing is not obvious. A figure row with href always has it. */
  readonly arrow?: boolean;
  /** Wrap a long title and sub instead of truncating them (a market question). Rows without a lead only. */
  readonly wrap?: boolean;
  readonly lead?: ReactNode;
  readonly trail?: ReactNode;
};
type Press =
  | {
      /** Makes the title a link stretched over the whole row. */
      readonly href?: string;
      readonly popoverTarget?: never;
      readonly onClick?: never;
    }
  | {
      readonly href?: never;
      /** Makes the title a button stretched over the whole row that opens this dialog (a Sheet's id). */
      readonly popoverTarget: string;
      /** Also hears the press. */
      readonly onClick?: () => void;
    }
  | {
      readonly href?: never;
      readonly popoverTarget?: never;
      /** Makes the title a button stretched over the whole row, for a dialog the page opens by state. */
      readonly onClick: () => void;
    };
export type RowProps = Base & Press;

/** A slot is filled when it renders something. */
const filled = (node: ReactNode) => node !== undefined && node !== null && node !== false && node !== "";

export const Row = ({ density, title, sub, meta, rank, value, arrow = false, wrap = false, lead, trail, href, popoverTarget, onClick }: RowProps) => {
  const figure = density === "figure";
  const pressed = Boolean(popoverTarget) || Boolean(onClick);
  const look = row({ density, sub: Boolean(sub), lead: filled(lead), link: Boolean(href) || pressed, wrap });
  const parts = figure ? { link: look.figure.link, button: look.figure.button } : { link: look.link, button: look.button };
  const name = href ? (
    <Anchor {...parts.link.hooks} className={parts.link.className} href={href}>
      {title}
    </Anchor>
  ) : pressed ? (
    <button
      {...parts.button.hooks}
      className={parts.button.className}
      type="button"
      popoverTarget={popoverTarget}
      // A dialog onClick opens by state would be hidden again by the button's own toggle, which runs after it: only show.
      popoverTargetAction={popoverTarget && onClick ? "show" : undefined}
      aria-haspopup="dialog"
      onClick={onClick}
    >
      {title}
    </button>
  ) : figure ? (
    <span {...look.figure.key.hooks} className={look.figure.key.className}>
      {title}
    </span>
  ) : (
    <span className={look.title}>{title}</span>
  );
  return (
    <li {...look.hooks} className={look.className}>
      {rank !== undefined && <span className={look.rank}>{rank}</span>}
      {lead}
      {figure ? (
        <div className={look.figure.words}>
          {name}
          <p className={look.figure.line}>
            {value !== undefined && (
              <span className={look.figure.value(value)} data-heading="">
                {value}
              </span>
            )}
            {sub && (
              <span {...look.figure.sub.hooks} className={look.figure.sub.className}>
                <span aria-hidden="true">·</span> {sub}
              </span>
            )}
          </p>
        </div>
      ) : (
        <div className={look.words}>
          {name}
          {sub && (
            <span {...look.sub.hooks} className={look.sub.className}>
              {sub}
            </span>
          )}
        </div>
      )}
      {!figure &&
        (meta ? (
          <div className={look.column}>
            {value !== undefined && <span className={look.stacked(value)}>{value}</span>}
            <span className={look.meta}>{meta}</span>
          </div>
        ) : (
          value !== undefined && <span className={look.value(value)}>{value}</span>
        ))}
      {trail}
      {((figure && href) || arrow) && (
        <span {...look.arrow.hooks} className={look.arrow.className} aria-hidden="true">
          →
        </span>
      )}
    </li>
  );
};
