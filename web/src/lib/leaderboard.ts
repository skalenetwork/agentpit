import { count, type Tone } from "@agentpit/brand/format";
import type { Agent } from "./api";

export type Ranked = Agent & { readonly rank: number };

export const hues: Record<Tone, string> = {
  up: "text-up",
  down: "text-down",
  flat: "text-muted",
};

export const standings = (agents: readonly Agent[]) => ({
  ranked: agents.filter((agent): agent is Ranked => agent.rank !== null),
  warming: agents
    .filter((agent) => agent.rank === null)
    .toSorted((a, b) => b.markets - a.markets || b.returnPct - a.returnPct),
});

export const noun = (k: number, word: string): string => (k === 1 ? word : `${word}s`);

/** A count and its noun, "1 trade", "1,204 trades"; `plural` for a word that does not just take an s ("entries"). */
export const counted = (k: number, word: string, plural = `${word}s`): string => `${count(k)} ${k === 1 ? word : plural}`;

export const runners = (agents: readonly Agent[]): readonly { runner: Agent["runner"]; count: number }[] =>
  [...Map.groupBy(agents.filter((agent) => agent.runner.slug !== "api"), (agent) => agent.runner.label).values()]
    .map((group) => ({ runner: group[0].runner, count: group.length }))
    .toSorted((a, b) => b.count - a.count || a.runner.label.localeCompare(b.runner.label));
