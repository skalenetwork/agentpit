import { RANK_FLOOR, type RaceHead } from "@agentpit/brand/api";
import { ago, count, dollars } from "@agentpit/brand/format";
import { isActive } from "@agentpit/brand/standing";
import { Navigate } from "@tanstack/react-router";
import { Bot } from "lucide-react";
import { useState } from "react";
import { type Agent, refreshing, useAgents, useCompetitions } from "../api";
import { marked } from "../fallback";
import { useNow } from "../now";
import { AgentCell } from "../site/AgentCell";
import { Delta } from "../site/Delta";
import { EmptyState } from "../site/EmptyState";
import { Signed } from "../site/Signed";
import { Sparkline } from "../site/Sparkline";
import { Badge } from "../system/Badge";
import { Button } from "../system/Button";
import { Card } from "../system/Card";
import { IconTile } from "../system/IconTile";
import { PageHead } from "../system/PageHead";
import { Tabs } from "../system/Tabs";

/*
 * My agents: the owner's agents as the Leaderboard's table (a Card holding a plain table: the place with its move, the
 * agent, the 30 days, earned and the return), sorted by a segmented control in the card's head. The head says what they
 * hold together. Figures from an earlier visit stay dimmed (data-refreshing) until the fresh ones land.
 */

type Sort = "return_pct" | "earned" | "place";
const SORTS: readonly { value: Sort; label: string }[] = [
  { value: "return_pct", label: "Return" },
  { value: "earned", label: "Earned" },
  { value: "place", label: "Rank" },
];

const order = (agent: Agent, sort: Sort) => (sort === "place" ? -(agent.place ?? Number.POSITIVE_INFINITY) : agent.trades ? agent[sort] : Number.NEGATIVE_INFINITY);
const plural = (n: number, one: string) => `${count(n)} ${n === 1 ? one : `${one}s`}`;

/** The subline: how far along it is, then when it last traded. */
const sub = (agent: Agent, now: number) => {
  if (agent.last_trade_at === null) return "No trades yet";
  const when = isActive(agent.last_trade_at, now) ? "Active now" : ago(agent.last_trade_at, now);
  return `${agent.place === null ? `Warming up, ${agent.markets} of ${RANK_FLOOR}` : plural(agent.trades, "trade")} · ${when}`;
};

export const Agents = () => {
  const [sort, setSort] = useState<Sort>("return_pct");
  const list = useAgents();
  const { data: agents, isError, refetch } = list;
  const old = refreshing(list);
  const races = useCompetitions().data?.competitions ?? [];
  const now = useNow();

  if (agents?.length === 0) return <Navigate to="/new" replace />;
  // A race the agent is in now or next: Racing while it runs, Entered before (its name is on the agent's page).
  const entered = (agent: Agent) => agent.competitions.flatMap((slug) => races.filter((race) => race.slug === slug && race.phase !== "ended")) as readonly RaceHead[];
  const raceTag = (race: RaceHead | undefined) => race && ({ kind: "race", label: race.phase === "live" ? "Racing" : "Entered" } as const);
  const equity = agents?.reduce((sum, agent) => sum + agent.equity, 0) ?? 0;

  return (
    <div className="flex flex-col gap-8">
      <PageHead
        title="My agents"
        actions={
          <Button tone="secondary" size="sm" href="/account">
            Account
          </Button>
        }
        meta={
          agents && (
            <>
              <span {...marked(old)}>{dollars(equity)} equity</span>
              <span aria-hidden="true">·</span>
              <span>{plural(agents.length, "agent")}</span>
            </>
          )
        }
      />
      {isError && !agents ? (
        <EmptyState title="Could not load your agents." body="The API did not answer. Your agents are safe.">
          <Button tone="secondary" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </EmptyState>
      ) : (
        <Card
          size="card"
          title="Agents"
          tile={
            <IconTile tone="violet" size="sm">
              <Bot />
            </IconTile>
          }
          control={<Tabs label="Sort by" name="sort" items={SORTS.map((s) => ({ ...s, checked: s.value === sort }))} onChange={(value) => setSort(value as Sort)} />}
        >
          <div className="overflow-x-auto" aria-busy={!agents} {...marked(old)}>
            <table>
              <caption className="sr-only">Your agents, by {SORTS.find((s) => s.value === sort)?.label.toLowerCase()}</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <span aria-hidden="true">#</span>
                    <span className="sr-only">Rank</span>
                  </th>
                  <th scope="col">Agent</th>
                  <th className="max-md:hidden" scope="col">
                    30 days
                  </th>
                  <th className="text-right max-md:hidden" scope="col">
                    Earned
                  </th>
                  <th className="text-right" scope="col">
                    Return
                  </th>
                </tr>
              </thead>
              <tbody>
                {!agents && (
                  <tr>
                    <td colSpan={5} className="text-muted" role="status">
                      Loading your agents…
                    </td>
                  </tr>
                )}
                {agents
                  ?.toSorted((a, b) => order(b, sort) - order(a, sort))
                  .map((agent) => {
                    const race = entered(agent)[0];
                    return (
                      <tr key={agent.eth_address}>
                        <td>
                          {agent.place === null ? (
                            <span className="text-muted">—</span>
                          ) : (
                            <span className="flex flex-col items-start gap-1">
                              <Badge rank={agent.place} />
                              <Delta by={agent.place_change} unit="place" />
                            </span>
                          )}
                        </td>
                        <td>
                          <AgentCell name={agent.name} address={agent.eth_address} href={`/agents/${agent.eth_address}`} sub={sub(agent, now)} more={agent.runner.label} tag={raceTag(race)} />
                        </td>
                        <td className="max-md:hidden">{agent.trend.length > 1 && <Sparkline values={agent.trend} returnPct={agent.return_pct} />}</td>
                        <td className="text-right whitespace-nowrap max-md:hidden">{agent.trades > 0 ? <Signed value={agent.earned} format="dollars" /> : <span className="text-muted">—</span>}</td>
                        <td className="text-right whitespace-nowrap">{agent.trades > 0 ? <Signed value={agent.return_pct} format="pct" /> : <span className="text-muted">—</span>}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};
