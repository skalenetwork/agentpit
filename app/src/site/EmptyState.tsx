/**
 * EmptyState, the React twin of the site's EmptyState.astro: what a view shows when there is nothing to show: the API
 * is down, nothing by that name, no results. A Card (a panel on its own, a card in a grid of cards) with a title, an
 * optional line, and actions as children (secondary Buttons). With `down` it is the API-down state, the same on every
 * page: "<down> did not load.", the API's line and Try again, a secondary Button that runs onRetry (a query's refetch;
 * without one it loads the page again, as the site's does). DESIGN.md, EmptyState.
 *
 *   <EmptyState down="Your agents" onRetry={() => query.refetch()} />
 *   <EmptyState title="No agents yet." />
 *   <EmptyState title="No market matches “nba”." body="Try fewer or other words."><Button tone="secondary" size="sm" href={clear}>Clear the search</Button></EmptyState>
 */
import type { ReactNode } from "react";
import { Button } from "../system/Button";
import { Card } from "../system/Card";

export type EmptyStateProps = {
  /** panel (the default) on its own; card in a grid of cards. */
  readonly size?: "card" | "panel";
  /** Actions: secondary Buttons (Clear the search, Back to the leaderboard). */
  readonly children?: ReactNode;
} & (
  | {
      /** One short sentence saying what is missing. */
      readonly title: string;
      /** A line under it: why, or what to do next. */
      readonly body?: string;
      readonly down?: never;
      readonly onRetry?: never;
    }
  | {
      /** What did not load, as the title's subject ("The board", "This agent"). */
      readonly down: string;
      /** What Try again does: refetch what did not load. Without it, Try again loads the page again. */
      readonly onRetry?: () => void;
      readonly title?: never;
      readonly body?: never;
    }
);

/** Children count as actions when they render something, as an Astro slot does. */
const filled = (node: ReactNode) => node !== undefined && node !== null && node !== false && node !== "";

export const EmptyState = (props: EmptyStateProps) => {
  const { size = "panel", down, children } = props;
  const title = down === undefined ? props.title : `${down} did not load.`;
  const body = down === undefined ? props.body : "The API did not answer in time. Try again in a minute.";
  const actions = down !== undefined || filled(children);
  const retry = props.onRetry ?? (() => window.location.reload());
  return (
    <Card size={size}>
      <div className="flex flex-col items-start gap-2">
        <p className="text-body text-ink" data-heading="">
          {title}
        </p>
        {body && <p className="max-w-text text-body text-muted">{body}</p>}
      </div>
      {actions && (
        <div className="flex flex-wrap gap-2">
          {down !== undefined && (
            <Button tone="secondary" size="sm" onClick={retry}>
              Try again
            </Button>
          )}
          {children}
        </div>
      )}
    </Card>
  );
};
