/**
 * What the agent list looks like right after a change, before the server
 * confirms it. Pure, so each one is tested on its own; `api.ts` applies them
 * in `onMutate` and rolls back on error. A list that is not loaded yet, or an
 * agent not in it (say, one just created), is left as it is.
 */

interface Owned {
  readonly eth_address: string;
  readonly name: string;
  readonly equity: number;
  readonly competitions: readonly string[];
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const update = <T extends Owned>(agents: readonly T[] | undefined, address: string, change: (agent: T) => T) => agents?.map((agent) => (same(agent.eth_address, address) ? change(agent) : agent));

export const renamed = <T extends Owned>(agents: readonly T[] | undefined, address: string, name: string) => update(agents, address, (agent) => ({ ...agent, name }));

export const removed = <T extends Owned>(agents: readonly T[] | undefined, address: string) => agents?.filter((agent) => !same(agent.eth_address, address));

/** A top-up brings equity back to `grant`, never down. */
export const toppedUp = <T extends Owned>(agents: readonly T[] | undefined, address: string, grant: number) =>
  update(agents, address, (agent) => ({ ...agent, equity: Math.max(agent.equity, grant) }));

/** The amount the server says it added, in place of the guess. */
export const minted = <T extends Owned>(agents: readonly T[] | undefined, address: string, before: number, amount: number) =>
  update(agents, address, (agent) => ({ ...agent, equity: before + amount }));

/**
 * Enters or leaves a competition. `exclusive`: one agent per person in a
 * competition with prizes, so entering one takes the others out.
 */
export const entered = <T extends Owned>(agents: readonly T[] | undefined, address: string, slug: string, enter: boolean, exclusive: boolean) =>
  agents?.map((agent) => {
    const others = agent.competitions.filter((entry) => entry !== slug);
    if (same(agent.eth_address, address)) return { ...agent, competitions: enter ? [...others, slug] : others };
    return enter && exclusive && others.length !== agent.competitions.length ? { ...agent, competitions: others } : agent;
  });
