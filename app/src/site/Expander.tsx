/**
 * Expander, the React twin of the site's Expander.astro: the same recipe (Expander.ts) and sheet (Expander.css). How a
 * long list opens in place: the <summary> of a <details>, so the state is the browser's own (no state, no script). A
 * pill centred on a hairline, "Show all 12" and a chevron that turns over as it opens. With fold it stays, saying the
 * fold; without, it goes once open and the rest follows on. under: a step above it while shut, under a list in a Card
 * (16px) or a Sheet (8px). DESIGN.md, Need X, use Y.
 *
 *   <details><Expander label="Show all 12" under="card" /><ul className="divide-y divide-line">…the rest…</ul></details>
 */
import { type ExpanderUnder, expander, expanderParts as part } from "@agentpit/brand/system/components/Expander.ts";
import { ChevronDown } from "lucide-react";

export interface ExpanderProps {
  /** What it opens, said whole ("Show all 114 agents"). */
  readonly label: string;
  /** What it says once open, to fold the list back; left out, the expander goes once open. */
  readonly fold?: string;
  /** Under a list, what it sits in: a step above it while shut, 16px in a Card, 8px in a Sheet. */
  readonly under?: ExpanderUnder;
}

export const Expander = ({ label, fold, under }: ExpanderProps) => {
  const { className, hooks } = expander({ fold: Boolean(fold), under });
  return (
    <summary {...hooks} className={className}>
      <span {...part.rule.hooks} className={part.rule.className} aria-hidden="true" />
      <span {...part.pill.hooks} className={part.pill.className}>
        <span {...part.shut.hooks}>{label}</span>
        {fold && <span {...part.open.hooks}>{fold}</span>}
        <ChevronDown {...part.chevron.hooks} className={part.chevron.className} aria-hidden="true" />
      </span>
      <span {...part.rule.hooks} className={part.rule.className} aria-hidden="true" />
    </summary>
  );
};
