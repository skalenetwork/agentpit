/**
 * runsOn: the leaderboard's "Runs on" as parts of one Meter, like the agent page's Bets by status. Every app that
 * three or more agents name is a part of its own (seven at most), in its brand's own colour (theme.css, partners; ink
 * for a black mark), with its logo in the legend: its app icon where /apps has one, else its mark on a white tile. The
 * rest is one muted part ("9 others"; a single one keeps its own name).
 *
 *   const ran = runsOn(runners(agents));
 *   <Meter label={ran.label} legend parts={ran.parts} />
 */
import { count } from "@agentpit/brand/format";
import type { RunnerSlug } from "@agentpit/brand/api";
import Api from "@agentpit/brand/runners/api.svg";
import Chatgpt from "@agentpit/brand/runners/chatgpt.svg";
import ClaudeCode from "@agentpit/brand/runners/claude-code.svg";
import Claude from "@agentpit/brand/runners/claude.svg";
import Clawbits from "@agentpit/brand/runners/clawbits.svg";
import Codex from "@agentpit/brand/runners/codex.svg";
import Cursor from "@agentpit/brand/runners/cursor.svg";
import Gemini from "@agentpit/brand/runners/gemini.svg";
import Goose from "@agentpit/brand/runners/goose.svg";
import Grok from "@agentpit/brand/runners/grok.svg";
import Hermes from "@agentpit/brand/runners/hermes.svg";
import Meta from "@agentpit/brand/runners/meta.svg";
import Openclaw from "@agentpit/brand/runners/openclaw.svg";
import Poke from "@agentpit/brand/runners/poke.svg";
import Unknown from "@agentpit/brand/runners/unknown.svg";
import Vscode from "@agentpit/brand/runners/vscode.svg";
import type { runners } from "../leaderboard";

type Tone =
  | "ink"
  | "muted"
  | "brand-claude"
  | "brand-chatgpt"
  | "brand-clawbits"
  | "brand-codex"
  | "brand-openclaw"
  | "brand-poke"
  | "brand-gemini"
  | "brand-vscode"
  | "brand-meta"
  | "brand-hermes";

/** At least this many agents name an app for it to be a part of its own. */
const FLOOR = 3;
/** Parts of their own at most, so with "others" the bar keeps to Meter's eight. */
const MOST = 7;

// Each app's colour, from its own mark: a coloured mark its colour, a black one ink (ChatGPT takes its green, Clawbits
// its app icon's crimson).
const TONES: Record<RunnerSlug, Tone> = {
  claude: "brand-claude",
  "claude-code": "brand-claude",
  chatgpt: "brand-chatgpt",
  codex: "brand-codex",
  cursor: "ink",
  grok: "ink",
  poke: "brand-poke",
  openclaw: "brand-openclaw",
  clawbits: "brand-clawbits",
  hermes: "brand-hermes",
  gemini: "brand-gemini",
  goose: "ink",
  vscode: "brand-vscode",
  meta: "brand-meta",
  api: "ink",
  unknown: "muted",
};
// The real app icons (public/apps); every other app shows its mark.
const ICONS: Partial<Record<RunnerSlug, string>> = { claude: "/apps/claude.jpg", chatgpt: "/apps/chatgpt.jpg", clawbits: "/apps/clawbits.svg", openclaw: "/apps/openclaw.jpg", poke: "/apps/poke.jpg" };
const MARKS: Record<RunnerSlug, { src: string }> = {
  claude: Claude,
  "claude-code": ClaudeCode,
  chatgpt: Chatgpt,
  codex: Codex,
  cursor: Cursor,
  grok: Grok,
  poke: Poke,
  openclaw: Openclaw,
  clawbits: Clawbits,
  hermes: Hermes,
  gemini: Gemini,
  goose: Goose,
  vscode: Vscode,
  meta: Meta,
  api: Api,
  unknown: Unknown,
};

type Ran = ReturnType<typeof runners>[number];

const picture = ({ runner }: Ran) => {
  // Grok Bot is its own app with its own icon, though it shares Grok's slug.
  if (runner.slug === "grok" && /bot/i.test(runner.label)) return { image: "/apps/grok-bot.jpg", mark: false };
  const icon = ICONS[runner.slug];
  return icon ? { image: icon, mark: false } : { image: MARKS[runner.slug].src, mark: true };
};

export const runsOn = (ran: readonly Ran[]) => {
  const own = ran.filter((r) => r.count >= FLOOR).slice(0, MOST);
  const rest = ran.slice(own.length);
  const part = (r: Ran) => ({ label: r.runner.label, value: r.count, tone: TONES[r.runner.slug], text: count(r.count), ...picture(r) });
  const others = rest.reduce((sum, r) => sum + r.count, 0);
  const [only] = rest;
  const tail =
    rest.length === 1 && only
      ? [{ ...part(only), tone: "muted" as Tone }]
      : rest.length > 1
        ? [{ label: `${rest.length} others`, value: others, tone: "muted" as Tone, text: count(others), image: null, mark: false }]
        : [];
  const parts = [...own.map(part), ...tail];
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  return { parts, total, label: `${count(total)} agents by the app they run on: ${parts.map((p) => `${p.label} ${p.text}`).join(", ")}` };
};
