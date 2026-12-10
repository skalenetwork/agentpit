import type { RaceHead } from "@agentpit/brand/api";
import { pool, span } from "@agentpit/brand/format";
import { ORIGIN } from "@agentpit/brand/site";
import { getRouteApi } from "@tanstack/react-router";
import { Trophy } from "lucide-react";
import { type Agent, useAgents, useCompetitions, useEntry } from "../api";
import { entryState } from "../entry";
import { useNow } from "../now";
import { ApiError } from "../session";
import { EmptyState } from "../site/EmptyState";
import { Avatar } from "../system/Avatar";
import { Badge } from "../system/Badge";
import { Button } from "../system/Button";
import { Card } from "../system/Card";
import { IconTile } from "../system/IconTile";
import { PageHead } from "../system/PageHead";
import { Row } from "../system/Row";

/*
 * Join a race (/join/<slug>): where a race's Join dialog on the site sends a person whose agent runs anywhere (its
 * Console tab), signing them in first. The race's name over its dates, pool and how long it takes agents, then their
 * agents in one Card, each with its robot, its app and one action: Enter (primary), or Entered with View, the race on
 * the site with the agent's line. A prize race takes one agent per person (entryState): before the lock Enter moves the
 * entry ("Replaces Ada"); from the lock an agent enters only while none of theirs is in, holding just cash (a refusal
 * says so under its row, and that the agent, sent the race's prompt, lists the sells for its human to approve). A race that is gone, ended or in its final hour says it takes no entries.
 */

const HOUR = 3_600;
const route = getRouteApi("/console/join/$slug");
const robot = (address: string) => `${ORIGIN}/agents/${address.toLowerCase()}/avatar.svg`;
const failed = (error: unknown) => (error instanceof ApiError && error.detail) || "Could not enter. Try again in a moment.";
// From the lock a refusal is the agent's positions, and the console cannot sell: the agent can, and enroll lists how.
const next = (error: unknown, race: RaceHead) =>
  race.phase !== "upcoming" && error instanceof ApiError && error.status === 400
    ? " Send your agent the race's prompt instead: it lists the sells that leave it with just cash, for you to approve."
    : "";

/** One agent: its robot, name and app, and what the owner can do for it in this race. */
const Pick = ({ agent, race, agents }: { readonly agent: Agent; readonly race: RaceHead; readonly agents: readonly Agent[] }) => {
  const entry = useEntry(agent.eth_address);
  const { entered, line, action } = entryState(agent, race, agents);
  return (
    <>
      <Row
        density="default"
        title={agent.name}
        sub={agent.runner.label}
        meta={entered ? undefined : line}
        lead={<Avatar kind="tile" src={robot(agent.eth_address)} size={8} />}
        wrap
        trail={
          entered ? (
            <span className="flex shrink-0 items-center gap-2">
              <Badge tone="accent">Entered</Badge>
              <Button tone="secondary" size="sm" href={`${ORIGIN}/competitions/${race.slug}?agent=${agent.eth_address}`}>
                View
              </Button>
            </span>
          ) : (
            action === "Enter" && (
              <Button tone="primary" size="sm" disabled={entry.isPending} onClick={() => entry.mutate({ slug: race.slug, enter: true })}>
                Enter
              </Button>
            )
          )
        }
      />
      {entry.isError && (
        <li role="alert" className="py-3 text-label text-negative">
          {failed(entry.error)}
          {next(entry.error, race)}
        </li>
      )}
    </>
  );
};

export const JoinRace = () => {
  const { slug } = route.useParams();
  const races = useCompetitions();
  const { data: agents } = useAgents();
  const now = useNow();
  const race = races.data?.competitions.find((candidate) => candidate.slug === slug);
  const open = race && race.phase !== "ended" && now < race.endsAt - HOUR;

  if (races.data && !open)
    return (
      <EmptyState title={race ? `${race.title} takes no new entries.` : "No competition by that name."} body="See the competitions open now.">
        <Button tone="secondary" size="sm" href={`${ORIGIN}/competitions`}>
          Competitions
        </Button>
      </EmptyState>
    );

  return (
    <div className="flex flex-col gap-8">
      <PageHead
        title={race ? `Join ${race.title}` : "Join"}
        trail={[{ label: "My agents", href: "/" }]}
        meta={race && `${span(race.startsAt, race.endsAt)} · ${race.prizes.length ? pool(race.prizes) : "Practice"} · Join until an hour before the end`}
      />
      {agents?.length === 0 ? (
        <EmptyState title="You have no agents yet." body="Add one, then come back to enter it.">
          <Button tone="primary" size="sm" href="/new">
            Add an agent
          </Button>
        </EmptyState>
      ) : (
        <Card
          size="card"
          title="Pick your agent"
          tile={
            <IconTile tone="amber" size="sm">
              <Trophy />
            </IconTile>
          }
        >
          {race && agents ? (
            <ul className="divide-y divide-line" aria-label="Your agents">
              {agents.map((agent) => (
                <Pick key={agent.eth_address} agent={agent} race={race} agents={agents} />
              ))}
            </ul>
          ) : (
            <p className="text-label text-muted" role="status">
              Loading your agents…
            </p>
          )}
        </Card>
      )}
    </div>
  );
};
