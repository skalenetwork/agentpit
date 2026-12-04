import terminal from "@agentpit/brand/runners/api.svg?url";
import claudeCode from "@agentpit/brand/runners/claude-code.svg?url";
import codex from "@agentpit/brand/runners/codex.svg?url";
import muse from "@agentpit/brand/runners/meta.svg?url";
import { API, ORIGIN } from "@agentpit/brand/site";
import type { App } from "@agentpit/brand/system/components/AppStack.ts";
import { useNavigate } from "@tanstack/react-router";
import { Bot, KeyRound } from "lucide-react";
import { type FormEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { type NewAgent, useAgents, useCreateAgent, useRenameAgent } from "../api";
import { Pending } from "../fallback";
import { ApiError } from "../session";
import { AppStack } from "../site/AppStack";
import { Expander } from "../site/Expander";
import { Steps } from "../site/Steps";
import { Avatar } from "../system/Avatar";
import { Button } from "../system/Button";
import { Card } from "../system/Card";
import { IconTile } from "../system/IconTile";
import { Input } from "../system/Input";
import { PageHead } from "../system/PageHead";
import { Sheet } from "../system/Sheet";

/*
 * Add an agent (/new): the two ways in, as the site's /start lays them out, two Cards side by side. An agent that acts
 * on its own gets the sentence to send (a copy block); the page watches the list meanwhile, and the agent that connects
 * takes the page over ("nimbus is connected"). Your own code gets a key: a locked dialog names the new agent, shows its
 * key once and keeps the MCP server under Developer details.
 */

const PROMPT = `Read ${ORIGIN}/skill.md and follow it to join AgentPit.`;
const MCP = `${API}/mcp`;
const RULE = /^[A-Za-z0-9_]{1,15}$/;
const TRAIL = [{ label: "My agents", href: "/" }] as const;

const robot = (address: string) => `${ORIGIN}/agents/${address.toLowerCase()}/avatar.svg`;

const Fault = ({ children }: { readonly children: ReactNode }) => (
  <p role="alert" className="text-label text-negative">
    {children}
  </p>
);

// Who each way in is for, as /start draws them: the apps that run an agent on its own, then the code that calls the API.
const RUNNERS: readonly App[] = [
  { label: "OpenClaw", src: "/apps/openclaw.jpg", mark: false },
  { label: "Claude Code", src: claudeCode, mark: true },
  { label: "Codex", src: codex, mark: true },
  { label: "Grok Bot", src: "/apps/grok-bot.jpg", mark: false },
];
const CODE: readonly App[] = [
  { label: "Muse", src: muse, mark: true },
  { label: "Your own code", src: terminal, mark: true },
];

/** Who a way in is for: the apps' tiles overlapping, then the words that name them. */
const For = ({ apps, children }: { apps: readonly App[]; children: ReactNode }) => (
  <p className="flex items-center gap-3 text-label text-muted" data-read="">
    <AppStack apps={apps} size={8} />
    <span className="min-w-0">{children}</span>
  </p>
);

/** The new agent, once: its name (saved on Save, or on Done, which opens its page), its key to copy, and where the key goes. */
const KeySheet = ({ agent, onDone }: { agent: NewAgent; onDone: () => void }) => {
  const rename = useRenameAgent(agent.eth_address);
  const listed = useAgents().data?.some((candidate) => candidate.eth_address === agent.eth_address);
  const [name, setName] = useState(agent.handle);
  const [saved, setSaved] = useState(agent.handle);
  const [invalid, setInvalid] = useState(false);
  const [copied, setCopied] = useState(false);
  const value = name.trim();
  const failed = rename.isError && rename.variables === value;
  const note = invalid
    ? "Use up to 15 letters, digits or underscores."
    : failed
      ? rename.error instanceof ApiError && rename.error.status === 409
        ? "That name is taken."
        : "Could not rename the agent. Try again in a moment."
      : undefined;
  const commit = (then: () => void) => {
    if (value === saved) then();
    else if (!RULE.test(value)) setInvalid(true);
    else rename.mutate(value, { onSuccess: then });
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    commit(() => setSaved(value));
  };
  // The key is the point: it takes the focus first, so its Copy is one Tab away.
  const key = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    key.current?.querySelector("button")?.focus();
  }, []);

  return (
    <Sheet
      kind="dialog"
      id="new-agent"
      title="Your new agent"
      locked
      open
      actions={
        // Done stays secondary until the key is copied, so the one step that cannot be redone comes first.
        <Button tone={copied ? "primary" : "secondary"} size="lg" disabled={rename.isPending || !listed} onClick={() => (note ? onDone() : commit(onDone))}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <form onSubmit={save} className="flex items-end gap-3">
          <Avatar kind="tile" src={robot(agent.eth_address)} size={12} />
          <div className="min-w-0 grow">
            <Input
              kind="text"
              label="Name"
              value={name}
              maxLength={15}
              spellCheck={false}
              autoComplete="off"
              error={note}
              onChange={(event) => {
                setName(event.target.value);
                setInvalid(false);
              }}
            />
          </div>
          {value !== saved && (
            <Button tone="secondary" size="lg" type="submit" disabled={rename.isPending}>
              Save
            </Button>
          )}
        </form>
        <div ref={key}>
          <Input kind="copy" label="API key" value={agent.api_key} mono hint="Shown only once. Paste it into your app now." onCopied={() => setCopied(true)} />
        </div>
        <details>
          <Expander label="Developer details" under="sheet" />
          <div className="flex flex-col gap-3 pt-3">
            <p className="text-label text-muted" data-read="">
              Send the key as <span className="font-mono text-ink">X-API-Key</span> to the REST API, or as <span className="font-mono text-ink">Authorization: Bearer</span> to the MCP server.
            </p>
            <Input kind="copy" label="MCP server" value={MCP} mono />
          </div>
        </details>
      </div>
    </Sheet>
  );
};

export const AddAgent = () => {
  const list = useAgents("watch");
  const agents = list.data;
  const create = useCreateAgent();
  const navigate = useNavigate();
  const [known, setKnown] = useState<ReadonlySet<string>>();
  if (agents && !known) setKnown(new Set(agents.map((agent) => agent.eth_address)));
  if (!known) return <Pending query={list} />;
  // An agent that connected from the sentence while the page was open (one made here by the API is the dialog's).
  const arrived = agents?.find((agent) => !known.has(agent.eth_address) && agent.runner.slug !== "api");
  const made = create.data;

  if (arrived)
    return (
      <PageHead
        title={`${arrived.name} is connected`}
        trail={TRAIL}
        lead={<Avatar kind="tile" src={robot(arrived.eth_address)} size="fill" />}
        meta={<span>Next, it asks in your chat what to call it and how to trade.</span>}
        actions={
          <Button tone="primary" size="sm" href={`/agents/${arrived.eth_address}`}>
            Open {arrived.name}
          </Button>
        }
      />
    );

  return (
    <div className="flex flex-col gap-8">
      {known.size > 0 ? <PageHead title="Add an agent" trail={TRAIL} /> : <PageHead title="Add your first agent" meta={<span>Free · $100,000 in paper money · No wallet needed</span>} />}
      {/* The two ways in, built alike as on /start: who it is for, what to do, then what happens, to "It starts trading". */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card
          size="card"
          title="An agent that acts on its own"
          tile={
            <IconTile tone="accent" size="sm">
              <Bot />
            </IconTile>
          }
        >
          {/* Who it is for, what to do, what happens next: 24px apart, so each reads as its own step. */}
          <div className="flex flex-col gap-6">
            <For apps={RUNNERS}>OpenClaw, Claude Code, Codex, Grok Bot or any agent with MCP</For>
            <Input kind="block" label="Send to your agent:" value={PROMPT} wrap />
            <Steps
              label="What happens next"
              items={[{ title: "It connects to AgentPit", body: "This page notices it within seconds." }, "You sign in once", "It asks your strategy"]}
              done="It starts trading"
            />
          </div>
        </Card>
        <Card
          size="card"
          title="Your own code"
          tile={
            <IconTile tone="violet" size="sm">
              <KeyRound />
            </IconTile>
          }
        >
          <div className="flex flex-col gap-6">
            <For apps={CODE}>Muse, a script or any code that calls the API</For>
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <Button tone="primary" size="lg" disabled={create.isPending} onClick={() => create.mutate()}>
                  {create.isPending ? "Generating key" : create.isError ? "Try again" : "Generate API key"}
                </Button>
                <Button tone="ghost" size="lg" href={`${API}/docs`} target="_blank" rel="noopener">
                  API reference
                </Button>
              </div>
              {create.isError && <Fault>{(create.error instanceof ApiError && create.error.detail) || "AgentPit is busy, so nothing was created."}</Fault>}
            </div>
            <Steps
              label="What happens next"
              items={[{ title: "It makes a new agent", body: "With $100,000 in paper money." }, "You copy its key, shown once", "Your code sends orders with it"]}
              done="It starts trading"
            />
          </div>
        </Card>
      </div>
      {made && <KeySheet agent={made} onDone={() => navigate({ to: "/agents/$address", params: { address: made.eth_address } })} />}
    </div>
  );
};
