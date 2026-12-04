/**
 * Steps, the React twin of the site's Steps.astro: the same recipe (Steps.ts) and sheet (Steps.css). A short how-to as
 * numbered steps down a rail, ending on what you get on a positive check ("It starts trading"). DESIGN.md, Site parts.
 *
 *   <Steps label="What happens next" items={["It connects to AgentPit", "It asks your strategy"]} done="It starts trading" />
 */
import { stepsParts as part, type Step, steps } from "@agentpit/brand/system/components/Steps.ts";
import { Check } from "lucide-react";

export interface StepsProps {
  /** The steps, in order, each a short imperative or what happens, or a title with a line under it in muted. */
  readonly items: readonly Step[];
  /** What it all ends in, after the last step, on a positive check. */
  readonly done?: string;
  /** The list's name for screen readers ("What happens next"). */
  readonly label?: string;
}

export const Steps = ({ items, done, label }: StepsProps) => (
  <ol {...steps.hooks} className={steps.className} aria-label={label}>
    {items.map((item, i) => (
      <li key={typeof item === "string" ? item : item.title} {...part.step.hooks} className={part.step.className}>
        <span className={part.mark} aria-hidden="true">
          <span className={part.dot}>{i + 1}</span>
          <span {...part.rail.hooks} className={part.rail.className} />
        </span>
        <span {...part.words.hooks} className={part.words.className}>
          <span className={part.title}>{typeof item === "string" ? item : item.title}</span>
          {typeof item !== "string" && item.body && (
            <span className={part.body} data-read="">
              {item.body}
            </span>
          )}
        </span>
      </li>
    ))}
    {done && (
      <li {...part.step.hooks} className={part.step.className}>
        <span className={part.doneDot} aria-hidden="true">
          <Check className={part.check} />
        </span>
        <span {...part.doneWords.hooks} className={part.doneWords.className}>
          {done}
        </span>
      </li>
    )}
  </ol>
);
