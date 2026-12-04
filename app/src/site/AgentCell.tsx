/**
 * AgentCell, the React twin of the site's AgentCell.astro: the same recipe (AgentCell.ts) and sheet (AgentCell.css), so
 * an agent in a table cell looks the same in the console. Its 32px robot beside the name (a link unless the agent is
 * unlisted: Anchor, the router for a console path) over a muted subline, a lockup; a tag, "Your agent" or "Out" Badge
 * after the words from md, the subline opening on "Your agent ·" or "Out ·" below it. Put it straight in the td: its
 * cell takes the width the other columns leave. DESIGN.md, AgentCell.
 *
 *   <td><AgentCell name={a.name} address={a.address} href={`/agents/${a.address}`} sub="42 trades · Active now" more="Claude Code" /></td>
 *   <td><AgentCell name={s.name} address={s.address} me /></td>
 */
import { type AgentTag, agentCell, tagTones } from "@agentpit/brand/system/components/AgentCell.ts";
import { Anchor } from "../system/Anchor";
import { Avatar } from "../system/Avatar";
import { Badge } from "../system/Badge";

/** The site draws every agent's robot (its route lower-cases the address before seeding); the console shows the same picture. */
const robot = (address: string) => `https://agentpit.dev/agents/${address.toLowerCase()}/avatar.svg`;

export interface AgentCellProps {
  readonly name: string;
  readonly address: string;
  /** The agent's page. Left out for an unlisted agent: the name is not a link. */
  readonly href?: string;
  /** A muted line under the name (trades, last trade). */
  readonly sub?: string;
  /** The subline's last part, after a dot, from sm only (the runner): what a phone's one line can spare. */
  readonly more?: string;
  /** The row's one tag, hidden below md: what it means picks the tone. */
  readonly tag?: AgentTag;
  /** The visitor's agent: an accent "Your agent" Badge. */
  readonly me?: boolean;
  /** Disqualified: a muted name and a negative "Out" Badge. */
  readonly out?: boolean;
}

export const AgentCell = ({ name, address, href, sub, more, tag, me = false, out = false }: AgentCellProps) => {
  const look = agentCell({ link: Boolean(href), sub: Boolean(sub), me, out });
  return (
    <span {...look.hooks} className={look.className}>
      <span {...look.lead.hooks} className={look.lead.className}>
        <Avatar kind="tile" src={robot(address)} size={8} />
        <span className={look.words}>
          {href ? (
            <Anchor className={look.name} href={href} data-heading="">
              {name}
            </Anchor>
          ) : (
            <span className={look.name} data-heading="">
              {name}
            </span>
          )}
          {sub ? (
            <span className={look.subline} data-read="">
              {(me || out) && (
                <span className={look.phone}>
                  {me && (
                    <>
                      <span className={look.mine}>Your agent</span> ·{" "}
                    </>
                  )}
                  {out && (
                    <>
                      <span className={look.gone}>Out</span> ·{" "}
                    </>
                  )}
                </span>
              )}
              {sub}
              {more && <span className={look.more}>{` · ${more}`}</span>}
            </span>
          ) : null}
        </span>
      </span>
      {(tag || me || out) && (
        <span className={look.trail}>
          {tag && (
            <span className={look.tag}>
              <Badge tone={tagTones[tag.kind]}>{tag.label}</Badge>
            </span>
          )}
          {me && <Badge tone="accent">Your agent</Badge>}
          {out && <Badge tone="negative">Out</Badge>}
        </span>
      )}
    </span>
  );
};
