import { quietly } from "./reload";

/**
 * Once the agent list is in, fetches each agent's page ahead of a click, in
 * the browser's idle time: the agent page's code and the public profile of up
 * to `cap` agents that have traded (the others have none yet). Each agent is
 * fetched once per page load; polling keeps the list fresh, not this.
 */

interface Listed {
  readonly eth_address: string;
  readonly trades: number;
}

export interface WarmEnv {
  readonly prefetch: (address: string) => void;
  readonly chunk: () => Promise<unknown>;
  readonly idle?: (task: () => void) => void;
  readonly cap?: number;
}

/** `requestIdleCallback` where there is one (not Safari), a short timeout elsewhere. */
export const whenIdle = (task: () => void) => {
  if (typeof requestIdleCallback === "function") requestIdleCallback(task, { timeout: 3000 });
  else setTimeout(task, 300);
};

export const createWarmer = ({ prefetch, chunk, idle = whenIdle, cap = 10 }: WarmEnv) => {
  const warmed = new Set<string>();
  let code: "cold" | "loading" | "warm" = "cold";
  return (agents: readonly Listed[]) => {
    const next = agents
      .filter(({ eth_address, trades }) => trades > 0 && !warmed.has(eth_address.toLowerCase()))
      .slice(0, Math.max(0, cap - warmed.size))
      .map(({ eth_address }) => eth_address);
    if (agents.length === 0 || (next.length === 0 && code !== "cold")) return;
    for (const address of next) warmed.add(address.toLowerCase());
    idle(() => {
      if (code === "cold") {
        code = "loading";
        void quietly(chunk).then((ok) => {
          code = ok ? "warm" : "cold";
        });
      }
      for (const address of next) prefetch(address);
    });
  };
};
