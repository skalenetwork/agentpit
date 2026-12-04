/**
 * AgentCell's recipe: the classes and hooks an agent's table cell of these props carries, shared by the site's
 * AgentCell.astro and the console's AgentCell.tsx, so the two never drift (DESIGN.md, AgentCell). The look the classes
 * cannot say is AgentCell.css.
 */
import type { BadgeTone } from "./Badge";

/**
 * What a row's one tag means: new on the board, a run of rising closes, the most trades today (the site's lib/site/board,
 * rowTags), or a competition the agent is entered in (the console's My agents).
 */
export type TagKind = "new" | "streak" | "busy" | "race";
export interface AgentTag {
  readonly kind: TagKind;
  readonly label: string;
}
export interface AgentCellLook {
  /** The name is a link (the agent's page); an unlisted agent's is not. */
  readonly link: boolean;
  /** A subline under the name: the words become a lockup. */
  readonly sub: boolean;
  /** The visitor's agent. */
  readonly me?: boolean;
  /** Disqualified. */
  readonly out?: boolean;
}

/** The tag's Badge tone, by what it means: new pink (people), a streak orange (heat), the busiest teal (trading), a race accent. */
export const tagTones = { new: "pink", streak: "orange", busy: "teal", race: "accent" } as const satisfies Record<TagKind, BadgeTone>;

/**
 * The class list and data hooks of the cell (className, hooks) and of each part: the robot and its words (lead), the
 * words (a lockup with a subline, else one line), the name, the subline and its phone-only opening ("Your agent ·" in
 * accent, "Out ·" in negative) and its sm-and-up tail (more), the Badges after the words (trail) and the tag's box. A
 * disqualified agent's name is muted, never faded (D9); without a subline the name truncates on its own line.
 */
export const agentCell = ({ link, sub, me = false, out = false }: AgentCellLook) => {
  const hooks: Record<string, string | undefined> = {
    "data-agent-cell": "",
    "data-agent-cell-lockup": sub ? "" : undefined,
  };
  return {
    className: "flex min-w-0 items-center gap-2",
    hooks,
    // The robot and its words; its min-width is the sheet's (AgentCell.css), so the Badges line up mid-row.
    lead: { className: "flex items-center gap-3", hooks: { "data-agent-cell-lead": "" } },
    words: sub ? "lockup" : "flex min-w-0",
    name: [link && "press", "text-label", out ? "text-muted" : "text-ink", !sub && "truncate"].filter(Boolean).join(" "),
    subline: "text-fine text-muted",
    phone: "md:hidden",
    mine: "text-accent",
    gone: "text-negative",
    more: "max-sm:hidden",
    // With a subline the Badges go below md (the subline opens on them instead), and so does a lone tag.
    trail: ["flex shrink-0 items-center gap-2", (sub || (!me && !out)) && "max-md:hidden"].filter(Boolean).join(" "),
    tag: "flex max-md:hidden",
  };
};
