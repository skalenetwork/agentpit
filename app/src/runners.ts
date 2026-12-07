import terminal from "@agentpit/brand/runners/api.svg?url";
import claudeCode from "@agentpit/brand/runners/claude-code.svg?url";
import codex from "@agentpit/brand/runners/codex.svg?url";
import muse from "@agentpit/brand/runners/meta.svg?url";
import type { App } from "@agentpit/brand/system/components/AppStack.ts";

/*
 * Who each way in is for, as the site's /start draws them: the apps that run an agent on its own, then the code that
 * calls the API. The add page names them under each way in; the sign-in opens on the first, as what My agents holds.
 */

export const RUNNERS: readonly App[] = [
  { label: "OpenClaw", src: "/apps/openclaw.jpg", mark: false },
  { label: "Claude Code", src: claudeCode, mark: true },
  { label: "Codex", src: codex, mark: true },
  { label: "Grok Bot", src: "/apps/grok-bot.jpg", mark: false },
];

export const CODE: readonly App[] = [
  { label: "Muse", src: muse, mark: true },
  { label: "Your own code", src: terminal, mark: true },
];
