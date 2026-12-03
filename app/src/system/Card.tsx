/**
 * Card, the React twin of the site's Card.astro: the same recipe (Card.ts) and sheet (Card.css), so it looks the same.
 * A group of related content on paper, tinted; never nested, never in a dialog or menu. With href the title is a link
 * stretched over the whole card (Anchor: the router for a path in the console). DESIGN.md, Card.
 *
 *   <Card size="card" title="Return" note="7 days" figure={{ value: "+12%", sub: "since Monday" }} />
 *   <Card size="card" title="Live competition" href="/competitions/13" figure={{ value: "$500", unit: "in prizes" }}
 *     tile={<IconTile tone="amber" size="sm"><Trophy /></IconTile>} note={<Badge tone="live">Live</Badge>} />
 *   <Card size="panel" title="How it works"><p className="text-body">…</p></Card>
 *
 * The site's named slots are props here: icon (a bare lucide glyph at size-4), tile (an IconTile at size sm, in place
 * of the icon), note (words, such as a date or a count, or markup on the right of the head, such as a Live Badge or a
 * w-12 Meter), control (Tabs in the head's right corner, instead of the note), value (markup for the figure's value
 * when it ticks; figure.value still gives its colour), sub (markup for the figure's sub line; it wins over figure.sub
 * and figure.change) and children (the body).
 */
import { type CardFigure, type CardSize, card } from "@agentpit/brand/system/components/Card.ts";
import type { ReactNode } from "react";
import { Anchor } from "./Anchor";

type Base = {
  /** card: every card in a page's grid of cards. panel: only a lone full-width reading block. */
  readonly size: CardSize;
  /** One big figure: the value (coloured by its sign), an optional unit and a one-line sub. */
  readonly figure?: CardFigure;
  readonly icon?: ReactNode;
  readonly tile?: ReactNode;
  /** Words (a date, a count) or markup (a Live Badge, a w-12 Meter), pushed to the right of the head. */
  readonly note?: ReactNode;
  readonly control?: ReactNode;
  readonly value?: ReactNode;
  readonly sub?: ReactNode;
  readonly children?: ReactNode;
};
export type CardProps = Base &
  (
    | {
        /** The card's small muted heading (13/20 label type). */
        readonly title?: string;
        readonly href?: never;
      }
    | {
        readonly title: string;
        /** Makes the whole card a link: the title is the link, stretched over the card. */
        readonly href: string;
      }
  );

/** A slot is filled when it renders something. */
const filled = (node: ReactNode) => node !== undefined && node !== null && node !== false && node !== "";

export const Card = ({ size, title, note, figure, href, icon, tile, control, value, sub, children }: CardProps) => {
  const look = card({ size, link: Boolean(href), control: filled(control) });
  // Words take the note prop's plain span; markup takes the note slot's, which lines up a Badge or a Meter.
  const words = typeof note === "string" || typeof note === "number";
  const head = Boolean(title) || filled(note) || filled(icon) || filled(tile) || filled(control);
  const subline = filled(sub) || Boolean(figure?.sub) || Boolean(figure?.change);
  return (
    <div {...look.hooks} className={look.className}>
      {head && (
        <div className={look.head}>
          {filled(tile) ? tile : icon}
          {title && (
            <h3 className={look.title}>
              {href ? (
                <Anchor {...look.link.hooks} className={look.link.className} href={href}>
                  {title}
                </Anchor>
              ) : (
                title
              )}
            </h3>
          )}
          {filled(control) ? (
            <div {...look.control.hooks} className={look.control.className}>
              {control}
            </div>
          ) : filled(note) && !words ? (
            <span className={look.notes}>{note}</span>
          ) : (
            filled(note) && <span className={look.note}>{note}</span>
          )}
        </div>
      )}
      {figure && (
        <div className={look.figure}>
          <p className={look.line}>
            <span className={look.value(figure.value)}>{filled(value) ? value : figure.value}</span>
            {figure.unit && <span className={look.unit}>{figure.unit}</span>}
          </p>
          {subline && (
            <p {...look.sub.hooks} className={look.sub.className}>
              {filled(sub) ? (
                sub
              ) : (
                <>
                  {figure.change && <span className={look.change(figure.change)}>{figure.change}</span>} {figure.sub}
                </>
              )}
            </p>
          )}
        </div>
      )}
      {children}
    </div>
  );
};
