import type { RaceHead } from "@agentpit/brand/api";
import type { Agent } from "./api";

type Owned = Pick<Agent, "eth_address" | "name" | "competitions">;

/**
 * Where one of the owner's agents stands with a race, and what the owner can do for it (the agent's Compete dialog and
 * the race's join page, /join/<slug>): entered, the line beside it, and its one action. A prize race takes one agent
 * per person: before the lock entering moves the person's entry to this agent ("Replaces Ada"); from the lock an agent
 * enters only while none of theirs is in ("Ada is entered"), and none leaves.
 */
export const entryState = (agent: Owned, race: Pick<RaceHead, "slug" | "phase" | "prizes">, agents: readonly Owned[]) => {
  const other = race.prizes.length ? agents.find((owned) => owned.eth_address !== agent.eth_address && owned.competitions.includes(race.slug)) : undefined;
  const entered = agent.competitions.includes(race.slug);
  const upcoming = race.phase === "upcoming";
  const line = entered ? (upcoming ? undefined : "Entered") : other && (upcoming ? `Replaces ${other.name}` : `${other.name} is entered`);
  const action: "Enter" | "Leave" | undefined = entered ? (upcoming ? "Leave" : undefined) : upcoming || !other ? "Enter" : undefined;
  return { entered, line, action } as const;
};
