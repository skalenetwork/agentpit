import { ApiError, transient } from "./session";

/** A deploy replaced the chunk this page was about to load: only a reload helps. */
export const stale = (error: unknown) =>
  error instanceof Error && /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(error.message);

export interface Trouble {
  /** What went wrong, in words for the person at the screen. */
  readonly text: string;
  /** What the action button does: ask again, or reload the page. */
  readonly action: "retry" | "reload";
  /** The console is already trying again on its own. */
  readonly recovering: boolean;
}

export const describe = (error: unknown): Trouble => {
  if (stale(error)) return { text: "AgentPit was updated. Reload to get the new version.", action: "reload", recovering: false };
  if (!(error instanceof ApiError)) return { text: "Something went wrong on this page.", action: "reload", recovering: false };
  const recovering = transient(error);
  switch (error.kind) {
    case "network":
      return { text: "Can't reach AgentPit. Check your connection; this retries on its own.", action: "retry", recovering };
    case "timeout":
      return { text: "AgentPit is taking too long to answer. This retries on its own.", action: "retry", recovering };
    case "session":
      return { text: "Could not renew your sign-in. This retries on its own.", action: "retry", recovering };
    case "invalid":
      return { text: "AgentPit sent something this page doesn't understand. Reload to get the latest version.", action: "reload", recovering };
    case "http":
      if (error.status === 404) return { text: "Not found.", action: "retry", recovering };
      if (error.status === 429) return { text: "Too many requests. This retries in a moment.", action: "retry", recovering };
      if (error.status >= 500) return { text: "AgentPit is having trouble. This retries on its own.", action: "retry", recovering };
      return { text: error.detail ?? "Could not load this.", action: "retry", recovering };
  }
};
