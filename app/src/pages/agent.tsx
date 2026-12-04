import { type Bet, type Profile, RANK_FLOOR, type RaceEntry, type RaceHead, stageText } from "@agentpit/brand/api";
import { betTabs, highlights, rowCaption, SHOWN, today, visible } from "@agentpit/brand/bets";
import { earnedTrend, glance, moneySplit } from "@agentpit/brand/figures";
import { ago, chance, count, dollars, pct, pool, shortDay, signedDollars, span, until, utcTime } from "@agentpit/brand/format";
import { ORIGIN } from "@agentpit/brand/site";
import { isActive } from "@agentpit/brand/standing";
import type { BadgeTone } from "@agentpit/brand/system/components/Badge.ts";
import { ticketOfBet } from "@agentpit/brand/tickets";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  Banknote,
  ChartLine,
  CircleCheck,
  CircleDot,
  CircleX,
  Clock,
  Ellipsis,
  ListChecks,
  LogOut,
  type LucideIcon,
  Split,
  Sun,
  TrendingDown,
  TrendingUp,
  Trophy,
  Wallet,
} from "lucide-react";
import { type FormEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { type Agent, GRANT, type Order, refreshing, useAgents, useCompetitions, useDeleteAgent, useEntry, useNewKey, useOrders, useProfile, useRaceEntries, useRenameAgent, useTopUp } from "../api";
import { marked, Pending } from "../fallback";
import { useNow } from "../now";
import { ApiError } from "../session";
import { BetSheet } from "../site/BetSheet";
import { EmptyState } from "../site/EmptyState";
import { Expander } from "../site/Expander";
import { MarketTile } from "../site/MarketTile";
import { Signed } from "../site/Signed";
import { Ticket } from "../site/Ticket";
import { TrendChart } from "../site/TrendChart";
import { WalletRow } from "../site/WalletRow";
import { Avatar } from "../system/Avatar";
import { Badge } from "../system/Badge";
import { Button } from "../system/Button";
import { Card } from "../system/Card";
import { IconTile } from "../system/IconTile";
import { Input } from "../system/Input";
import { Meter } from "../system/Meter";
import { PageHead } from "../system/PageHead";
import { Row } from "../system/Row";
import { Sheet } from "../system/Sheet";
import { Tabs } from "../system/Tabs";

/*
 * One agent, the owner's view: the site's agent page (web/src/pages/agents/[address].astro) on the same Profile, with
 * the same parts and props, so the two read as one product. The PageHead (the robot, the rank Badge, the runner and the
 * status; Share, the public page and a More menu of the owner's actions, each opening its dialog), then one card grid:
 * the four stat cards, the races it is in, how to get it trading (no trades yet), Earned beside Money, the best and
 * worst bets as tickets, the bets by status (and the resting orders), and the wallet when Money is not there to hold
 * it. Left out from the site's page: the Send card, the share studio, the latest activity, the daily bars, the bets by
 * status meter and the agents around it. Figures from an earlier visit stay dimmed (data-refreshing) until the fresh
 * ones land. Every dialog and the bet's dialog are mounted by state, one at a time, afresh on each open.
 */

const MCP = "https://api.agentpit.dev/mcp";
const FIRST_TRADE = "Read https://agentpit.dev/skill.md, then check my AgentPit portfolio and make your first trade.";
const KEY_NOTE = "Use the agent's API key: as Authorization: Bearer on this MCP server, or as X-API-Key on the REST API. Lost it? New key, under More, makes another.";
const TRAIL = [{ label: "My agents", href: "/" }] as const;
// Each status tab leads with its glyph, as the site's: open a dot, won a check, lost a cross, sold early out, split in two.
const TAB_ICONS = { open: CircleDot, won: CircleCheck, lost: CircleX, sold: LogOut, split: Split, orders: Clock } as const;
// The race's phase, as the site's phase Badge (lib/site/race): Starting soon is neutral with a dot.
const PHASES: Readonly<Record<RaceHead["phase"], { readonly label: string; readonly tone: BadgeTone; readonly dot?: boolean }>> = {
  live: { label: "Live", tone: "live" },
  upcoming: { label: "Entries open", tone: "accent" },
  locked: { label: "Starting soon", tone: "neutral", dot: true },
  ended: { label: "Ended", tone: "neutral" },
};

const route = getRouteApi("/console/agents/$address");

type Dialog = "share" | "topUp" | "compete" | "rename" | "key" | "remove";

const day = (at: number) => shortDay(new Date(at * 1000));
const counted = (n: number, word: string) => `${count(n)} ${n === 1 ? word : `${word}s`}`;
/** The site draws every agent's robot (its route lower-cases the address); the console shows the same picture. */
const robot = (address: string) => `${ORIGIN}/agents/${address.toLowerCase()}/avatar.svg`;
const failed = (error: unknown, otherwise: string) => (error instanceof ApiError && error.detail) || otherwise;

const Fault = ({ children }: { readonly children: ReactNode }) => (
  <p role="alert" className="text-label text-negative">
    {children}
  </p>
);

/** The head's meta line, as the site's: the rank Badge, the runner, the paper (only with no Earned chart to say since when) and the status. */
const Meta = ({ agent, profile, trended, now }: { agent: Agent; profile: Profile | undefined; trended: boolean; now: number }) => {
  const runner = (
    <span className="min-w-0 truncate">
      <span className="max-sm:hidden">Runs on </span>
      {agent.runner.label}
    </span>
  );
  if (!profile)
    return (
      <>
        {runner}
        {agent.trades === 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">No trades yet</span>
          </>
        )}
      </>
    );
  const place = profile.standing.place;
  const last = profile.money.capital >= 1 && !isActive(profile.lastTradeAt, now) ? ago(profile.lastTradeAt, now) : null;
  return (
    <>
      {place !== null ? (
        <Badge rank={place}>
          #{place} of {count(profile.standing.rankedCount)}
        </Badge>
      ) : (
        <Badge tone="neutral">Warming up</Badge>
      )}
      {runner}
      {!trended && (
        <>
          <span className="max-md:hidden" aria-hidden="true">
            ·
          </span>
          <span className="shrink-0 max-md:hidden">
            {dollars(profile.money.deposited)} paper since {day(profile.firstTradeAt)}
          </span>
        </>
      )}
      <span aria-hidden="true">·</span>
      <span className="shrink-0">
        {last === null ? (
          profile.money.capital < 1 ? (
            "No money left"
          ) : (
            "Active now"
          )
        ) : (
          <>
            <span className="max-sm:hidden">Last trade </span>
            {last}
          </>
        )}
      </span>
    </>
  );
};

/** The four stat cards, as the site's: the rank (or the markets to one), the return, today and the trades. */
const Stats = ({ profile: p }: { profile: Profile }) => {
  const place = p.standing.place;
  const moved = p.standing.placeChange;
  const rank = (
    <IconTile tone="violet" size="sm">
      <Trophy />
    </IconTile>
  );
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {place !== null ? (
        <Card
          size="card"
          title="Rank"
          tile={rank}
          figure={{
            value: `#${place}`,
            unit: `of ${count(p.standing.rankedCount)}`,
            change: moved ? `${moved > 0 ? "+" : "−"}${Math.abs(moved)}` : undefined,
            sub: moved === null ? "New today" : moved === 0 ? "Same as at 00:00" : `${Math.abs(moved) === 1 ? "place" : "places"} today`,
          }}
        />
      ) : (
        <Card
          size="card"
          title="Rank"
          tile={rank}
          figure={{ value: `${p.markets} of ${RANK_FLOOR}`, unit: "markets" }}
          sub={
            <span className="flex h-5 w-12 items-center">
              <Meter value={p.markets / RANK_FLOOR} segments={RANK_FLOOR} tone="violet" label={`${p.markets} of ${RANK_FLOOR} markets to a rank`} />
            </span>
          }
        />
      )}
      <Card
        size="card"
        title="Return"
        figure={{ value: pct(p.money.returnPct), sub: `on ${dollars(p.money.deposited)} paper` }}
        tile={
          <IconTile tone={p.money.returnPct > 0 ? "positive" : p.money.returnPct < 0 ? "negative" : "neutral"} size="sm">
            {p.money.returnPct < 0 ? <TrendingDown /> : <TrendingUp />}
          </IconTile>
        }
      />
      <Card
        size="card"
        title="Today"
        figure={{ value: signedDollars(today(p.money)), sub: "since 00:00 UTC" }}
        tile={
          <IconTile tone="sun" size="sm">
            <Sun />
          </IconTile>
        }
      />
      <Card
        size="card"
        title="Trades"
        figure={{ value: count(p.trades), sub: `in ${counted(p.markets, "market")}` }}
        tile={
          <IconTile tone="teal" size="sm">
            <ArrowLeftRight />
          </IconTile>
        }
      />
    </div>
  );
};

/** Where the agent stands in a race: its words for the row's sub, and its return as the row's value once it has one. */
const placing = ({ race, standing, above, below }: RaceEntry): { readonly words: readonly string[]; readonly value?: string } => {
  const { rank, returnPct, behind, wouldRank, bids } = standing;
  if (race.phase === "upcoming" || race.phase === "locked") return { words: [] };
  if (standing.disqualified) return { words: ["Out"] };
  if (rank === null) return { words: race.phase === "ended" ? ["Did not place"] : wouldRank ? ["No trades yet", `one trade puts it #${wouldRank}`] : ["No trades yet"] };
  const value = pct(returnPct);
  if (race.phase === "ended") return { words: race.final ? [`Finished #${rank} of ${race.ranked}`] : [`#${rank} at the bell`, "final coming in"], value };
  const gap = rank === 1 ? below && `${dollars(below.behind ?? 0)} ahead of ${below.name}` : above && `${dollars(behind ?? 0)} behind ${above.name}`;
  const shift = bids?.rank && bids.rank !== rank ? `#${bids.rank} at the bids` : null;
  return { words: [`#${rank} of ${race.ranked}`, ...[gap, shift].filter((text): text is string => Boolean(text))], value };
};

/** The races it is in (the owner's): each with its phase, where it stands, the race on the site, and Leave while entries are open. */
const Competitions = ({ address, entries, now }: { address: string; entries: readonly RaceEntry[]; now: number }) => {
  const leave = useEntry(address);
  return (
    <Card
      size="card"
      title="Competitions"
      tile={
        <IconTile tone="amber" size="sm">
          <Trophy />
        </IconTile>
      }
    >
      <ul className="divide-y divide-line">
        {entries.map((entry) => {
          const { race, standing } = entry;
          const phase = race.phase === "ended" && race.final ? { ...PHASES.ended, label: "Final" } : PHASES[race.phase];
          const { words, value } = placing(entry);
          return (
            <Row
              key={race.slug}
              density="default"
              title={race.title}
              sub={[...(race.phase === "ended" ? [] : [stageText(race, now)]), ...words].join(" · ") || undefined}
              value={value}
              wrap
              trail={
                <span className="flex shrink-0 items-center gap-2">
                  {/* On a phone the words keep the room: the stage they open on already says the phase. */}
                  <span className="flex max-sm:hidden">
                    <Badge tone={phase.tone} dot={phase.dot}>
                      {phase.label}
                    </Badge>
                  </span>
                  <Button tone="secondary" size="sm" href={`${ORIGIN}/competitions/${race.slug}?agent=${standing.address}`} target="_blank" rel="noreferrer">
                    View
                  </Button>
                  {race.phase === "upcoming" && (
                    <Button tone="danger" size="sm" disabled={leave.isPending} onClick={() => leave.mutate({ slug: race.slug, enter: false })}>
                      Leave
                    </Button>
                  )}
                </span>
              }
            />
          );
        })}
      </ul>
      {leave.isError && <Fault>{failed(leave.error, "Could not leave. Try again in a moment.")}</Fault>}
    </Card>
  );
};

/** No trades yet: what to send the agent's app (or, for an API agent, the MCP server it calls) to make its first. */
const FirstTrade = ({ agent, race }: { agent: Agent; race: RaceHead | undefined }) => {
  const line = race
    ? `${agent.name} is entered in ${race.title} but has not traded yet. ${race.phase === "live" ? "One trade" : "One trade after the start"} puts it on the board.`
    : `${dollars(agent.equity)} of paper money is ready.`;
  return (
    <Card
      size="card"
      title={`Get ${agent.name} trading`}
      tile={
        <IconTile tone="teal" size="sm">
          <ArrowLeftRight />
        </IconTile>
      }
    >
      <p className="max-w-text text-body text-pretty text-ink">{line}</p>
      {agent.runner.slug === "api" ? (
        <Input kind="copy" label="MCP server" value={MCP} mono hint={KEY_NOTE} />
      ) : (
        <Input kind="block" label={`Send this to ${agent.runner.label}`} value={FIRST_TRADE} wrap hint="In the same app and sign-in: another app makes a new agent." />
      )}
    </Card>
  );
};

/** Earned over time beside where the money is, as the site's; with no money split the wallet is a card of its own, last. */
const Money = ({ profile: p, now }: { profile: Profile; now: number }) => {
  const trend = earnedTrend(p);
  const split = moneyOf(p);
  if (!trend.shown && !split) return null;
  const parts = split
    ? [
        { label: "Cash", value: split.cash, tone: "gold" as const },
        { label: "In open bets", value: split.inOpen, tone: "accent" as const },
        ...(split.unpaid >= 1 ? [{ label: "Waiting to be paid", value: split.unpaid, tone: "teal" as const }] : []),
      ].map((part) => ({ ...part, text: dollars(part.value) }))
    : [];
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {trend.shown && (
        <div className={split ? "grid grid-cols-1 lg:col-span-2" : "col-span-full grid grid-cols-1"}>
          <Card
            size="card"
            title="Earned"
            figure={{ value: signedDollars(p.money.earned), unit: `since ${day(p.firstTradeAt)}` }}
            tile={
              <IconTile tone="neutral" size="sm">
                <ChartLine />
              </IconTile>
            }
          >
            <TrendChart
              id="agent-earned"
              tone="signed"
              points={trend.points}
              reference={trend.reference}
              live={isActive(p.lastTradeAt, now)}
              floor={p.money.deposited / 100}
              axis={trend.axis}
              tips={trend.tips}
              label={trend.label}
            />
          </Card>
        </div>
      )}
      {split && (
        <div className={trend.shown ? "grid grid-cols-1" : "col-span-full grid grid-cols-1"}>
          <Card
            size="card"
            title="Money"
            figure={{ value: dollars(split.worth), unit: "paper money on SKALE" }}
            tile={
              <IconTile tone="neutral" size="sm">
                <Banknote />
              </IconTile>
            }
          >
            <div className="mt-auto flex flex-col">
              <Meter label={`${dollars(split.worth)}: ${parts.map((part) => `${part.text} ${part.label.toLowerCase()}`).join(", ")}`} legend parts={parts} />
              <ul className="divide-y divide-line border-t border-line">
                <WalletRow address={p.address} title="Wallet" lead />
              </ul>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};

/** The money split, as the site's: left out with no money left (cash would read below zero) and with no bets. */
const moneyOf = (p: Profile) => {
  const money = p.money.capital >= 1 ? moneySplit(p) : null;
  return money && (money.openN > 0 || money.settledN > 0 || money.unpaid >= 1) ? money : null;
};

/** Its best and worst bets as tickets, as the site's: the best on paper, the worst at night, each opening its bet. */
const Highlights = ({ profile, now, onOpen }: { profile: Profile; now: number; onOpen: (bet: Bet) => void }) => {
  const pair = highlights(profile.bets);
  if (!pair) return null;
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {(
        [
          ["Best bet", pair.best, "light"],
          ["Worst bet", pair.worst, "dark"],
        ] as const
      ).map(([title, bet, tone]) => (
        <Card
          key={title}
          size="card"
          title={title}
          tile={
            <IconTile tone={bet.pnl < 0 ? "negative" : "positive"} size="sm">
              {bet.pnl < 0 ? <TrendingDown /> : <TrendingUp />}
            </IconTile>
          }
        >
          <div className="flex justify-center py-4">
            <Ticket ticket={ticketOfBet(bet, profile)} tone={tone} now={now} onOpen={() => onOpen(bet)} />
          </div>
        </Card>
      ))}
    </div>
  );
};

/** A bet's row, as the site's: the question over the stake and side, its money over when it closes, opening its dialog. */
const BetRow = ({ bet, now, onOpen }: { bet: Bet; now: number; onOpen: (bet: Bet) => void }) => (
  <Row
    density="default"
    title={bet.title}
    sub={`${dollars(bet.cost)} on ${bet.outcome} at ${chance(bet.entry)}`}
    meta={glance(rowCaption(bet, now).text)}
    value={signedDollars(bet.pnl)}
    onClick={() => onOpen(bet)}
    lead={<MarketTile icon={bet.icon} title={bet.title} category={bet.category} size={8} />}
  />
);

interface Tab {
  readonly value: string;
  readonly name: string;
  readonly n: number;
  readonly icon: LucideIcon;
}

/**
 * Every bet by status, as the site's Bets card (radio Tabs in the head, a panel each, opening on the newest bet's
 * status), and the resting orders as the last tab. One tab has no Tabs: the note names it.
 */
const Bets = ({ profile, orders, now, onOpen }: { profile: Profile | undefined; orders: readonly Order[]; now: number; onOpen: (bet: Bet) => void }) => {
  const view = profile ? betTabs(profile) : null;
  const tabs: readonly Tab[] = [
    ...(view?.tabs.map((t) => ({ value: t.status, name: t.label, n: t.n, icon: TAB_ICONS[t.status] })) ?? []),
    ...(orders.length ? [{ value: "orders", name: "Orders", n: orders.length, icon: TAB_ICONS.orders }] : []),
  ];
  // The tab the owner picked, kept while it is there; else the newest bet's status.
  const [chosen, setChosen] = useState<string>();
  const [only] = tabs;
  if (!only) return null;
  const active = tabs.find((t) => t.value === chosen)?.value ?? view?.active ?? "orders";
  return (
    <div data-tab-panels>
      <Card
        size="card"
        title="Bets"
        note={tabs.length > 1 ? undefined : `${only.name} · ${count(only.n)}`}
        tile={
          <IconTile tone="neutral" size="sm">
            <ListChecks />
          </IconTile>
        }
        control={
          // A tab that comes or goes (a status's first bet, the last order filled) starts the radios afresh on the
          // active tab, so one stays checked; the panels, and a Show all left open, stay.
          tabs.length > 1 && (
            <Tabs
              key={tabs.map((t) => t.value).join()}
              label="Bets by status"
              name="bets"
              onChange={setChosen}
              items={tabs.map((t) => ({ label: `${t.name} ${count(t.n)}`, value: t.value, checked: t.value === active, icon: t.icon }))}
            />
          )
        }
      >
        {view?.tabs.map((t) => {
          const cut = visible(t.bets.length, SHOWN);
          return (
            <div key={t.status} data-panel="">
              {t.n > 1 && (
                <p className="mb-2 text-label text-muted" data-read="">
                  Total <Signed value={t.shown} format="dollars" />
                </p>
              )}
              <ul className="divide-y divide-line">
                {t.bets.slice(0, cut).map((bet) => (
                  <BetRow key={bet.id} bet={bet} now={now} onOpen={onOpen} />
                ))}
              </ul>
              {cut < t.bets.length && (
                <details>
                  <Expander label={`Show all ${count(t.bets.length)}`} under="card" />
                  <ul className="divide-y divide-line border-t border-line">
                    {t.bets.slice(cut).map((bet) => (
                      <BetRow key={bet.id} bet={bet} now={now} onOpen={onOpen} />
                    ))}
                  </ul>
                </details>
              )}
            </div>
          );
        })}
        {orders.length > 0 && (
          <div data-panel="">
            <p className="mb-2 text-label text-muted" data-read="">
              Resting orders fill when the Polymarket book reaches the price.
            </p>
            <ul className="divide-y divide-line">
              {orders.map((order) => (
                <Row
                  key={order.id}
                  density="default"
                  title={order.title}
                  sub={`${order.side === "BUY" ? "Buy" : "Sell"} ${count(Number(order.original_size))} ${order.outcome} at ${chance(Number(order.price))}`}
                  value={dollars(Number(order.price) * Number(order.original_size))}
                  lead={<MarketTile icon={profile?.bets.find((bet) => bet.title === order.title)?.icon ?? null} title={order.title} category={null} size={8} />}
                />
              ))}
            </ul>
          </div>
        )}
      </Card>
    </div>
  );
};

/** With no Money card (no money left, no bets) the wallet is a small card of its own, last in the grid, as the site's. */
const WalletCard = ({ profile }: { profile: Profile }) => (
  <Card
    size="card"
    title="Wallet"
    note={`as of ${utcTime(new Date(profile.valuedAt * 1000))}`}
    tile={
      <IconTile tone="neutral" size="sm">
        <Wallet />
      </IconTile>
    }
  >
    <ul className="divide-y divide-line">
      <WalletRow address={profile.address} title="Paper money on SKALE" />
    </ul>
  </Card>
);

interface Opened {
  readonly open: boolean;
  readonly onClose: () => void;
}

const ShareDialog = ({ line, url, image, open, onClose }: Opened & { line: string; url: string; image: string }) => (
  <Sheet
    kind="dialog"
    id="share"
    title="Share the agent"
    open={open}
    onClose={onClose}
    actions={
      <Button tone="secondary" size="lg" href={`https://x.com/intent/post?${new URLSearchParams({ text: line, url })}`} target="_blank" rel="noreferrer">
        Post on X
      </Button>
    }
  >
    <img className="h-auto w-full rounded-item border border-line" src={image} width={1200} height={630} alt="" />
    <Input kind="copy" label="Link" value={url} />
  </Sheet>
);

const TopUpDialog = ({ agent, now, open, onClose }: Opened & { agent: Agent; now: number }) => {
  const top = useTopUp(agent.eth_address);
  const wait = agent.next_top_up_at - now;
  return (
    <Sheet
      kind="dialog"
      id="topup"
      title="Top up paper money"
      open={open}
      onClose={onClose}
      actions={
        <Button tone="primary" size="lg" disabled={wait > 0 || top.isPending} onClick={() => top.mutate(undefined, { onSuccess: (minted) => minted > 0 && onClose() })}>
          Top up
        </Button>
      }
    >
      <p className="text-muted">
        {wait > 0
          ? `It can top up again in ${until(wait)}.`
          : `Adds about ${dollars(GRANT - agent.equity)} of paper money, bringing equity back to ${dollars(GRANT)}. It can top up again 24 hours later.`}
        {agent.competitions.length > 0 && " Top-ups pause from the start of the agent's run in a competition until its final values are in."}
      </p>
      {top.data === 0 && wait <= 0 && <p className="text-label text-muted">Nothing to add: equity is already {dollars(GRANT)}.</p>}
      {top.isError && <Fault>{failed(top.error, "Could not top up. Try again in a moment.")}</Fault>}
    </Sheet>
  );
};

const RenameDialog = ({ agent, open, onClose }: Opened & { agent: Agent }) => {
  const rename = useRenameAgent(agent.eth_address);
  const field = useRef<HTMLInputElement>(null);
  // The Sheet focuses its ✕ unless focus is already inside: the name field takes it first, so typing renames.
  useLayoutEffect(() => {
    if (open) field.current?.focus();
  }, [open]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name"));
    if (name === agent.name) onClose();
    else rename.mutate(name, { onSuccess: onClose });
  };
  const error = rename.isError ? (rename.error instanceof ApiError && rename.error.status === 409 ? "That name is taken." : "Could not rename the agent. Try again in a moment.") : undefined;
  return (
    <Sheet
      kind="dialog"
      id="rename"
      title="Rename agent"
      open={open}
      onClose={onClose}
      actions={
        // The actions sit outside the body, so Save submits the form by its id.
        <Button tone="primary" size="lg" type="submit" form="rename-form" disabled={rename.isPending}>
          Save
        </Button>
      }
    >
      <form id="rename-form" onSubmit={submit}>
        <Input
          ref={field}
          kind="text"
          label="Name"
          name="name"
          defaultValue={agent.name}
          required
          maxLength={15}
          pattern="\w+"
          title="Letters, digits and underscores"
          autoComplete="off"
          error={error}
        />
      </form>
    </Sheet>
  );
};

/** A confirm, then a second, locked dialog that shows the new key once (a step that turns locked is a second Sheet). */
const NewKeyDialog = ({ agent, open, onClose }: Opened & { agent: Agent }) => {
  const renew = useNewKey(agent.eth_address);
  return (
    <>
      <Sheet
        kind="dialog"
        id="key"
        title={`New key for ${agent.name}?`}
        open={open && !renew.data}
        onClose={onClose}
        actions={
          <>
            <Button tone="secondary" size="lg" onClick={onClose}>
              Cancel
            </Button>
            <Button tone="primary" size="lg" disabled={renew.isPending} onClick={() => renew.mutate()}>
              Get new key
            </Button>
          </>
        }
      >
        <p className="text-muted">The current key stops working right away. {agent.name} keeps its wallet, positions and competitions.</p>
        {renew.isError && <Fault>Could not make a new key. Try again in a moment.</Fault>}
      </Sheet>
      <Sheet
        kind="dialog"
        id="key-shown"
        title="New API key"
        locked
        open={open && Boolean(renew.data)}
        actions={
          <Button tone="primary" size="lg" onClick={onClose}>
            Done
          </Button>
        }
      >
        <Input kind="copy" label="API key" value={renew.data ?? ""} mono hint="Shown only once. Paste it into your app now." />
      </Sheet>
    </>
  );
};

const DeleteDialog = ({ agent, open, onClose }: Opened & { agent: Agent }) => {
  const navigate = useNavigate();
  const remove = useDeleteAgent(agent.eth_address);
  return (
    <Sheet
      kind="dialog"
      id="remove"
      title={`Delete ${agent.name}?`}
      open={open}
      onClose={onClose}
      actions={
        <>
          <Button tone="secondary" size="lg" onClick={onClose}>
            Cancel
          </Button>
          <Button
            tone="danger"
            size="lg"
            disabled={remove.isPending}
            onClick={() => {
              remove.mutate();
              void navigate({ to: "/" });
            }}
          >
            Delete agent
          </Button>
        </>
      }
    >
      <p className="text-muted">
        Its wallet, positions and history are removed. This cannot be undone.{" "}
        {agent.runner.slug === "api" ? "Its API key stops working." : `If ${agent.runner.label} is still connected, its next call starts a new agent. Remove the connector there to stop it.`} It still
        counts toward your agent limit until a day after it was created.
      </p>
      {remove.isError && <Fault>Could not delete the agent. Try again in a moment.</Fault>}
    </Sheet>
  );
};

/** The open races: enter or leave each, and where entering moves the person's one prize entry, which agent it replaces. */
const CompeteDialog = ({ agent, races, now, open, onClose }: Opened & { agent: Agent; races: readonly RaceHead[]; now: number }) => {
  const agents = useAgents().data ?? [];
  const entry = useEntry(agent.eth_address);
  return (
    <Sheet kind="dialog" id="compete" title="Compete" open={open} onClose={onClose}>
      <ul className="divide-y divide-line">
        {races.map((race) => {
          const other = race.prizes.length ? agents.find((owned) => owned.eth_address !== agent.eth_address && owned.competitions.includes(race.slug)) : undefined;
          const entered = agent.competitions.includes(race.slug);
          const upcoming = race.phase === "upcoming";
          const line = entered ? (upcoming ? undefined : "Entered") : other && (upcoming ? `Replaces ${other.name}` : `${other.name} is entered`);
          const action = entered ? (upcoming ? "Leave" : undefined) : upcoming || !other ? "Enter" : undefined;
          return (
            <Row
              key={race.slug}
              density="default"
              title={race.title}
              sub={`${span(race.startsAt, race.endsAt)} · ${stageText(race, now)} · ${pool(race.prizes)}`}
              meta={line}
              wrap
              trail={
                action && (
                  <Button tone={entered ? "danger" : "primary"} size="sm" disabled={entry.isPending} onClick={() => entry.mutate({ slug: race.slug, enter: !entered })}>
                    {action}
                  </Button>
                )
              }
            />
          );
        })}
      </ul>
      {entry.isError && <Fault>{failed(entry.error, "Could not update the entry. Try again in a moment.")}</Fault>}
      <p className="text-label text-muted">
        Top-ups pause from the start of the agent's run until the final values are in.{" "}
        <a className="link" href={`${ORIGIN}/competitions#how-it-works`} target="_blank" rel="noreferrer">
          How it works
        </a>{" "}
        ·{" "}
        <a className="link" href={`${ORIGIN}/competitions/rules`} target="_blank" rel="noreferrer">
          Official rules
        </a>
      </p>
    </Sheet>
  );
};

const View = ({ agent, now }: { agent: Agent; now: number }) => {
  // The dialog on screen, or the last one while it fades out; round mounts each open afresh (empty fields, no old error).
  const [dialog, setDialog] = useState<{ readonly kind: Dialog; readonly open: boolean; readonly round: number }>();
  const [bet, setBet] = useState<{ readonly id: string; readonly open: boolean }>();
  const show = (kind: Dialog) => setDialog((last) => ({ kind, open: true, round: (last?.round ?? 0) + 1 }));
  const close = () => setDialog((last) => last && { ...last, open: false });
  const races = useCompetitions().data?.competitions.filter(({ phase }) => phase !== "ended") ?? [];
  const entries = useRaceEntries(agent.eth_address).data ?? [];
  const profiled = useProfile(agent);
  const { data: profile, isError, refetch } = profiled;
  const list = useAgents();
  const old = refreshing(list) || refreshing(profiled);
  const orders = useOrders(agent).data ?? [];
  const page = `${ORIGIN}/agents/${agent.eth_address}`;
  const iso = new Date(now * 1000).toISOString();
  const open = (picked: Bet) => setBet({ id: picked.id, open: true });
  const more = [
    ...(agent.equity < GRANT ? [{ label: "Top up", onSelect: () => show("topUp") }] : []),
    ...(races.length > 0 ? [{ label: "Compete", onSelect: () => show("compete") }] : []),
    { label: "Rename", onSelect: () => show("rename") },
    ...(agent.runner.slug === "api" ? [{ label: "New key", onSelect: () => show("key") }] : []),
    { label: "Delete", tone: "danger" as const, onSelect: () => show("remove") },
  ];
  const opened = { open: dialog?.open === true, onClose: close };
  const round = dialog?.round;
  const picked = bet && profile?.bets.find((candidate) => candidate.id === bet.id);

  return (
    <div className="flex flex-col gap-8">
      <PageHead
        title={agent.name}
        trail={TRAIL}
        refreshing={old}
        lead={<Avatar kind="tile" src={robot(agent.eth_address)} size="fill" />}
        meta={<Meta agent={agent} profile={profile} trended={profile ? earnedTrend(profile).shown : false} now={now} />}
        actions={
          <>
            {profile && (
              <Button tone="secondary" size="sm" onClick={() => show("share")}>
                Share
              </Button>
            )}
            {agent.trades > 0 && (
              <Button tone="secondary" size="sm" href={page} target="_blank" rel="noreferrer">
                Public page
              </Button>
            )}
            <Button tone="ghost" size="sm" icon label="More" popoverTarget="more">
              <Ellipsis />
            </Button>
            <Sheet kind="menu" id="more" label="More" items={more} />
          </>
        }
      />
      {/* One card grid: every card from the stat cards to the wallet, one size and gap-4 across and down. */}
      <div className="flex flex-col gap-4" {...marked(old)}>
        {profile && <Stats profile={profile} />}
        {entries.length > 0 && <Competitions address={agent.eth_address} entries={entries} now={now} />}
        {agent.trades === 0 && <FirstTrade agent={agent} race={entries.find(({ race }) => race.phase !== "ended")?.race} />}
        {profile && <Money profile={profile} now={now} />}
        {profile && <Highlights profile={profile} now={now} onOpen={open} />}
        {!profile && isError && <EmptyState size="card" down="This agent" onRetry={() => void refetch()} />}
        <Bets profile={profile} orders={orders} now={now} onOpen={open} />
        {profile && !moneyOf(profile) && <WalletCard profile={profile} />}
      </div>
      {picked && bet && profile && (
        <BetSheet key={picked.id} bet={picked} i={profile.bets.indexOf(picked)} now={now} open={bet.open} onClose={() => setBet((last) => last && { ...last, open: false })} />
      )}
      {dialog?.kind === "share" && profile && (
        <ShareDialog key={round} {...opened} line={profile.share} url={`${page}?d=${iso.slice(0, 10)}&ref=${agent.eth_address}`} image={`${page}/og/${iso.slice(0, 13)}.png`} />
      )}
      {dialog?.kind === "topUp" && <TopUpDialog key={round} {...opened} agent={agent} now={now} />}
      {dialog?.kind === "compete" && <CompeteDialog key={round} {...opened} agent={agent} races={races} now={now} />}
      {dialog?.kind === "rename" && <RenameDialog key={round} {...opened} agent={agent} />}
      {dialog?.kind === "key" && <NewKeyDialog key={round} {...opened} agent={agent} />}
      {dialog?.kind === "remove" && <DeleteDialog key={round} {...opened} agent={agent} />}
    </div>
  );
};

export const AgentPage = () => {
  const { address } = route.useParams();
  const list = useAgents();
  const agents = list.data;
  const now = useNow();
  const agent = agents?.find((candidate) => candidate.eth_address.toLowerCase() === address.toLowerCase());
  if (!agents) return <Pending query={list} />;
  if (!agent)
    return (
      <div className="flex flex-col gap-8">
        <PageHead title="Not found" trail={TRAIL} />
        <EmptyState title="This agent was deleted or is not yours." />
      </div>
    );
  return <View key={agent.eth_address} agent={agent} now={now} />;
};
