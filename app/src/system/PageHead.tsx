/**
 * PageHead, the React twin of the site's PageHead.astro: the same recipe (PageHead.ts) and sheet (PageHead.css), so it
 * looks the same. The head of every data page: one per page, first in the column, and it always renders the page's h1
 * in text-title. Never in a Card or a Sheet. DESIGN.md, PageHead.
 *
 * Top to bottom: an optional breadcrumb (the ancestors through Anchor, ending on the title marked aria-current), then
 * the title block (an optional lead picture beside the h1 and its muted meta line) with the actions pushed right and
 * centred on it, then any rows under the head (children).
 *
 *   <PageHead title="SirBetsALot" trail={[{ label: "Leaderboard", href: "/agents" }]}
 *     lead={<Avatar kind="tile" src={avatar} size="fill" />}
 *     meta={<><Badge rank={1}>#1 of 87</Badge><span>Runs on Claude Code</span><span aria-hidden="true">·</span><span>Active now</span></>}
 *     actions={<Button tone="secondary" size="sm" popoverTarget="share">Share</Button>} />
 *
 * The site's named slots are props here: lead (an Avatar at size fill, always with a meta line: the head is then a
 * lockup and sizes it), meta (words, Badges and links, one element per phrase, separated by a hidden ·), actions
 * (secondary Buttons only). metaAt="end" moves the meta line to the head's right end, before the actions (not with a
 * lead). refreshing dims the head (data-refreshing, aria-busy) while what it says, from an earlier visit, is fetched again.
 */
import { type PageHeadCrumb, type PageHeadMetaAt, pageHead } from "@agentpit/brand/system/components/PageHead.ts";
import type { ReactNode } from "react";
import { Anchor } from "./Anchor";

export interface PageHeadProps {
  /** The h1, in text-title; a long name wraps, or, beside a lead, ends in an ellipsis. */
  readonly title: string;
  /** Ancestors, outermost first. The breadcrumb ends on the title, marked aria-current. */
  readonly trail?: readonly PageHeadCrumb[];
  /** under (the default): the meta line under the title. end: at the head's right end, in line with the title. */
  readonly metaAt?: PageHeadMetaAt;
  readonly lead?: ReactNode;
  readonly meta?: ReactNode;
  readonly actions?: ReactNode;
  /** Rows under the head: a meter line, a countdown, an Input kind="copy". */
  readonly children?: ReactNode;
  /** What it says is from an earlier visit and is being fetched again: dimmed (theme.css, data-refreshing) and busy. */
  readonly refreshing?: boolean;
}

/** A slot is filled when it renders something. */
const filled = (node: ReactNode) => node !== undefined && node !== null && node !== false && node !== "";

export const PageHead = ({ title, trail, metaAt = "under", lead, meta, actions, children, refreshing = false }: PageHeadProps) => {
  const pictured = filled(lead);
  const lined = filled(meta);
  const end = lined && metaAt === "end" && !pictured;
  const acted = filled(actions);
  // A lead beside the title and its meta line is a lockup: the words take the picture's height (theme.css, lockup).
  const look = pageHead({ lockup: pictured && lined, refreshing });
  return (
    <header {...look.hooks} className={look.className}>
      {trail?.length ? (
        <nav {...look.crumbs.hooks} aria-label="Breadcrumb">
          <ol {...look.trail.hooks} className={look.trail.className}>
            {trail.map((crumb) => (
              <li key={crumb.href} className={look.crumb}>
                <Anchor className={look.crumbLink} href={crumb.href}>
                  {crumb.label}
                </Anchor>
                <span className={look.slash} aria-hidden="true">
                  /
                </span>
              </li>
            ))}
            <li className={look.here} aria-current="page">
              {title}
            </li>
          </ol>
        </nav>
      ) : null}
      <div className={look.row}>
        <div {...look.block.hooks} className={look.block.className}>
          {pictured && (
            <span {...look.lead.hooks} className={look.lead.className}>
              {lead}
            </span>
          )}
          <div className={look.words}>
            <h1 className={look.title}>{title}</h1>
            {lined && !end && (
              <p {...look.meta.hooks} className={look.meta.className}>
                {meta}
              </p>
            )}
          </div>
        </div>
        {(acted || end) && (
          <div className={look.side}>
            {end && (
              <p {...look.end.hooks} className={look.end.className}>
                {meta}
              </p>
            )}
            {acted && actions}
          </div>
        )}
      </div>
      {filled(children) && <div className={look.rows}>{children}</div>}
    </header>
  );
};
