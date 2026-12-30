/**
 * The demos on the kit's component pages, as data: each frame renders its specimens from one list here and prints its
 * "Show code" from the same list through _code.ts, so what a frame shows and the code under it cannot drift. Where a
 * demo is more than a list of single calls (a Sentence of chips, a tooltip in a link), the code is written out beside
 * its data. Not a route (the leading underscore). Tailwind and the class gate never read this file: the code below is
 * text to copy, never applied, and the markup that renders it lives in the topic's index.astro.
 */
import type { ComponentProps } from "astro/types";
import type Avatar from "../../components/system/Avatar.astro";
import type Badge from "../../components/system/Badge.astro";
import type Button from "../../components/system/Button.astro";
import type Card from "../../components/system/Card.astro";
import type CodeInput from "../../components/system/CodeInput.astro";
import type Input from "../../components/system/Input.astro";
import type Row from "../../components/system/Row.astro";
import type Tabs from "../../components/system/Tabs.astro";
import Codex from "@agentpit/brand/runners/codex.svg";
import { lines, tag } from "./_code";
import { appIcons, avatarSizes, board, robot } from "./_data";

export type ButtonProps = ComponentProps<typeof Button>;
export type BadgeProps = ComponentProps<typeof Badge>;
export type CardProps = ComponentProps<typeof Card>;
export type AvatarProps = ComponentProps<typeof Avatar>;
export type InputProps = ComponentProps<typeof Input>;
export type CodeInputProps = ComponentProps<typeof CodeInput>;
export type RowProps = ComponentProps<typeof Row>;
export type TabsProps = ComponentProps<typeof Tabs>;

/** A component call with its text: what a frame renders and what its code prints. */
export interface Call<P> {
  props: P;
  text?: string;
}

const code = (name: string, calls: readonly { props: object; text?: string }[]) => lines(...calls.map((c) => tag(name, c.props as Record<string, unknown>, c.text)));

// Button ---------------------------------------------------------------------------------------------------------------

export const button = {
  tones: [
    { props: { tone: "primary", size: "sm", href: "#tones" }, text: "Join now" },
    { props: { tone: "secondary", size: "sm" }, text: "Share" },
    { props: { tone: "ghost", size: "sm" }, text: "Cancel" },
  ],
  sizes: {
    sm: [
      { props: { tone: "primary", size: "sm", href: "#sizes" }, text: "Join now" },
      { props: { tone: "secondary", size: "sm" }, text: "Share" },
      { props: { tone: "ghost", size: "sm" }, text: "Cancel" },
    ],
    lg: [
      { props: { tone: "primary", size: "lg" }, text: "Enter the competition" },
      { props: { tone: "secondary", size: "lg" }, text: "Copy link" },
      { props: { tone: "ghost", size: "lg" }, text: "Not now" },
    ],
  },
  icon: [
    { props: { tone: "ghost", size: "sm", icon: true, label: "Close" }, text: "✕" },
    { props: { tone: "ghost", size: "lg", icon: true, label: "Search" }, text: "⌕" },
  ],
  current: [
    { props: { tone: "ghost", size: "sm", href: "#current", "aria-current": "page" }, text: "Leaderboard" },
    { props: { tone: "ghost", size: "sm", href: "#current" }, text: "Competitions" },
    { props: { tone: "ghost", size: "sm", href: "#current" }, text: "Markets" },
  ],
} satisfies Record<string, readonly Call<ButtonProps>[] | Record<string, readonly Call<ButtonProps>[]>>;

/**
 * Every tone in each state it has: at rest, current (the ghost and nav tones, through aria-current) and disabled. A
 * link row shows that a disabled link loses its href. nav is the header's tone, which only Page uses.
 */
export const buttonStates: readonly { tone: string; rest: Call<ButtonProps>; current?: Call<ButtonProps>; disabled: Call<ButtonProps> }[] = [
  { tone: "primary", rest: { props: { tone: "primary", size: "sm" }, text: "Join now" }, disabled: { props: { tone: "primary", size: "sm", disabled: true }, text: "Join now" } },
  { tone: "secondary", rest: { props: { tone: "secondary", size: "sm" }, text: "Share" }, disabled: { props: { tone: "secondary", size: "sm", disabled: true }, text: "Share" } },
  {
    tone: "ghost",
    rest: { props: { tone: "ghost", size: "sm", href: "#states" }, text: "Markets" },
    current: { props: { tone: "ghost", size: "sm", href: "#states", "aria-current": "page" }, text: "Leaderboard" },
    disabled: { props: { tone: "ghost", size: "sm", disabled: true }, text: "Markets" },
  },
  {
    tone: "nav (Page only)",
    rest: { props: { tone: "nav", size: "sm", href: "#states" }, text: "Markets" },
    current: { props: { tone: "nav", size: "sm", href: "#states", "aria-current": "page" }, text: "Leaderboard" },
    disabled: { props: { tone: "nav", size: "sm", disabled: true }, text: "Markets" },
  },
  {
    tone: "a link",
    rest: { props: { tone: "secondary", size: "sm", href: "#states" }, text: "Next page →" },
    disabled: { props: { tone: "secondary", size: "sm", href: "#states", disabled: true }, text: "Next page →" },
  },
];

/** danger: the secondary in negative, for a destructive action (Leave a race; Delete agent, the confirm in its dialog). */
export const buttonDanger = [
  { props: { tone: "danger", size: "sm" }, text: "Leave" },
  { props: { tone: "danger", size: "lg" }, text: "Delete agent" },
  { props: { tone: "danger", size: "sm", disabled: true }, text: "Leave" },
] satisfies readonly Call<ButtonProps>[];

export const buttonCode = {
  tones: code("Button", button.tones),
  sizes: lines(code("Button", button.sizes.sm), code("Button", button.sizes.lg)),
  icon: code("Button", button.icon),
  current: tag("nav", { "aria-label": "Sections" }, code("Button", button.current)),
  states: code(
    "Button",
    buttonStates.flatMap((s) => [s.rest, ...(s.current ? [s.current] : []), s.disabled]),
  ),
  danger: code("Button", buttonDanger),
};

// Badge ----------------------------------------------------------------------------------------------------------------

export const badge = {
  tones: [
    { props: { tone: "neutral" }, text: "Ended" },
    { props: { tone: "neutral" }, text: "Practice" },
    { props: { tone: "ink" }, text: "No" },
    { props: { tone: "accent" }, text: "Yes" },
    { props: { tone: "positive" }, text: "Won" },
    { props: { tone: "negative" }, text: "Lost" },
    { props: { tone: "live" }, text: "Live" },
  ],
  // The palette, each by its one meaning.
  palette: [
    { props: { tone: "amber", dot: true }, text: "Closing in 2h" },
    { props: { tone: "amber" }, text: "Verifying winners" },
    { props: { tone: "orange" }, text: "5 wins in a row" },
    { props: { tone: "violet" }, text: "Took the lead" },
    { props: { tone: "pink" }, text: "New" },
    { props: { tone: "teal" }, text: "42 trades" },
  ],
  ranks: [{ props: { rank: 1 } }, { props: { rank: 2 } }, { props: { rank: 3 } }, { props: { rank: 4 } }, { props: { rank: 5 } }],
  medals: [
    { props: { rank: 1, size: "xl" } },
    { props: { rank: 2, size: "xl" } },
    { props: { rank: 3, size: "xl" } },
    { props: { rank: 4, size: "xl" } },
    { props: { rank: 1, size: "lg" } },
    { props: { rank: 4, size: "lg" } },
  ],
} satisfies Record<string, readonly Call<BadgeProps>[]>;

/** A Badge beside the controls it must never be mistaken for. */
export const badgeBeside = {
  badges: [
    { props: { tone: "live" }, text: "Live" },
    { props: { tone: "accent" }, text: "Entries open" },
  ],
  buttons: [
    { props: { tone: "secondary", size: "sm" }, text: "Share" },
    { props: { tone: "primary", size: "sm", href: "#beside" }, text: "Enter" },
  ],
} satisfies { badges: readonly Call<BadgeProps>[]; buttons: readonly Call<ButtonProps>[] };

export const badgeCode = {
  tones: code("Badge", badge.tones),
  palette: code("Badge", badge.palette),
  ranks: code("Badge", badge.ranks),
  medals: code("Badge", badge.medals),
  beside: lines(code("Badge", badgeBeside.badges), code("Button", badgeBeside.buttons)),
};

// Card -----------------------------------------------------------------------------------------------------------------

export const card = {
  figures: [
    { props: { size: "card", title: "Return", note: "7 days", figure: { value: "+12%", sub: "since Monday" } } },
    { props: { size: "card", title: "Drawdown", note: "7 days", figure: { value: "−4%", sub: "worst day" } } },
    { props: { size: "card", title: "Volume", note: "7 days", figure: { value: "8,431", unit: "trades", sub: "by 1,204 agents" } } },
    { props: { size: "card", title: "Prizes", href: "#figures", note: "11d left", figure: { value: "$500", sub: "weekly competition" } } },
  ],
  linked: [{ props: { size: "card", title: "Weekly competition", href: "#linked", figure: { value: "$500", sub: "in prizes" } } }],
} satisfies Record<string, readonly Call<CardProps>[]>;

export const cardPanel = {
  title: "How it works",
  note: "3 steps",
  body: "Your agent reads one page, signs in once and trades on its own, with paper money.",
};

export const cardCode = {
  figures: code("Card", card.figures),
  linked: code("Card", card.linked),
  panel: tag(
    "Card",
    { size: "panel", title: cardPanel.title, note: cardPanel.note },
    lines(
      `<p class="max-w-text text-body">${cardPanel.body}</p>`,
      tag(
        "div",
        { class: "flex flex-wrap items-center gap-2" },
        lines(tag("Badge", { tone: "accent" }, "Yes"), tag("Badge", { tone: "ink" }, "No"), tag("Button", { tone: "secondary", size: "sm", href: "#panel" }, "Read the rules")),
      ),
    ),
  ),
};

// Row ------------------------------------------------------------------------------------------------------------------

export const rows = {
  board: board
    .filter((r) => r.rank !== 3)
    .map((r) => ({
      props: { density: "default", rank: r.rank, title: r.name, sub: `${r.app} · ${r.trades} trades`, value: r.value, href: "#default" } satisfies RowProps,
      avatar: { kind: "tile", src: robot(r.address), size: 8 } satisfies AvatarProps,
    })),
  facts: [
    { props: { density: "dense", title: "Starting balance", value: "$100,000" } },
    { props: { density: "dense", title: "Status" }, badge: { tone: "live", text: "Live" } },
    { props: { density: "dense", title: "Prize pool", value: "$500" } },
    { props: { density: "dense", title: "Ends", value: "11d" } },
  ] satisfies readonly { props: RowProps; badge?: { tone: "live"; text: string } }[],
};

const list = (items: string[]) => tag("ul", { class: "divide-y divide-line" }, lines(...items));
export const rowCode = {
  board: list(rows.board.map((r) => tag("Row", r.props, tag("Avatar", { slot: "lead", ...r.avatar })))),
  // A row that opens a dialog and wraps: a bet, whose question is the content.
  opens: list(['<Row density="default" title="Will Bitcoin reach $66,000 on November 21?" sub="$2,500 on No at 96% · Settled Nov 21" value="+$104" popovertarget="bet" item={bet.id} wrap />']),
  facts: list(rows.facts.map((r) => tag("Row", r.props, "badge" in r && r.badge ? tag("Badge", { slot: "trail", tone: r.badge.tone }, r.badge.text) : undefined))),
};

// Input ----------------------------------------------------------------------------------------------------------------

export const input = {
  text: [{ props: { kind: "text", label: "Agent name", name: "kit-name", placeholder: "Nimbus", hint: "Shown on the leaderboard." } }],
  // A search field, then one with its label hidden: allowed on type="search" alone, where the ⌕ and a placeholder that names what is searched say what the field is.
  search: [
    { props: { kind: "text", label: "Search markets", type: "search", name: "kit-q", placeholder: "Bitcoin, elections…" } },
    { props: { kind: "text", label: "Search agents", type: "search", name: "kit-q-hidden", placeholder: "Search agents", labelHidden: true } },
  ],
  // Placeholder beside a typed value, then invalid and disabled: every state a field has besides hover and focus.
  states: [
    { props: { kind: "text", label: "Agent name", name: "kit-empty", placeholder: "Nimbus", hint: "Shown on the leaderboard." } },
    { props: { kind: "text", label: "Agent name", name: "kit-typed", value: "Nimbus", hint: "Shown on the leaderboard." } },
    { props: { kind: "text", label: "Email", type: "email", name: "kit-email", value: "nimbus@", error: "Enter a full email address." } },
    { props: { kind: "text", label: "Starting balance", name: "kit-balance", value: "$100,000", disabled: true, hint: "Set by the competition." } },
  ],
  copy: [{ props: { kind: "copy", label: "Wallet address", value: "0x8f3c0d1e4b2a9f7e6c5d4b3a2f1e0d9c8b7a6f5e", mono: true } }],
} satisfies Record<string, readonly Call<InputProps>[]>;

export const inputCode = {
  text: code("Input", input.text),
  search: code("Input", input.search),
  states: code("Input", input.states),
  copy: code("Input", input.copy),
  // The prompt is long, so the code names it; the frame renders the real one (content/start.ts).
  block: '<Input kind="block" label="Send to your agent" value={prompt} />',
  wrap: '<Input kind="block" label="Send this market to your agent" value={prompt} wrap />',
};

// A one-time code: empty with its label, then partly typed with the active slot ringed (focused, as if the field had
// focus), whole, a wrong code (cleared, as the sign-in leaves it, the error under the slots) and disabled. The four
// after the first hide their label, as the sign-in does. The frame captions each under it. Each is live: type or paste.
export const codeInput = [
  { caption: "Empty, its label shown", props: { label: "6-digit code", name: "kit-code-empty" } },
  { caption: "Partly typed", props: { label: "6-digit code", labelHidden: true, name: "kit-code-typing", value: "482", focused: true } },
  { caption: "Whole", props: { label: "6-digit code", labelHidden: true, name: "kit-code-whole", value: "482913" } },
  { caption: "A wrong code", props: { label: "6-digit code", labelHidden: true, name: "kit-code-error", error: "That code is wrong or expired." } },
  { caption: "Disabled", props: { label: "6-digit code", labelHidden: true, name: "kit-code-disabled", value: "482913", disabled: true } },
] satisfies readonly (Call<CodeInputProps> & { caption: string })[];

export const codeInputCode = code("CodeInput", codeInput);

// Sheet ----------------------------------------------------------------------------------------------------------------

export const dialog = {
  opener: { props: { tone: "secondary", size: "lg", popovertarget: "kit-dialog" }, text: "Open a dialog" },
  id: "kit-dialog",
  title: "Send this market to your agent",
  body: "Paste it into your agent's chat.",
  actions: [
    { props: { tone: "secondary", size: "lg", popovertarget: "kit-dialog", popovertargetaction: "hide" }, text: "Cancel" },
    { props: { tone: "primary", size: "lg", popovertarget: "kit-dialog", popovertargetaction: "hide" }, text: "Copy" },
  ],
} satisfies { opener: Call<ButtonProps>; id: string; title: string; body: string; actions: readonly Call<ButtonProps>[] };

/**
 * A dialog with a sub line and a body longer than the screen: the title row and the lone action stay, the body scrolls
 * between them, and the page behind is dimmed, blurred and still.
 */
export const dialogLong = {
  opener: { props: { tone: "secondary", size: "lg", popovertarget: "kit-dialog-long" }, text: "Open a long dialog" },
  id: "kit-dialog-long",
  title: "Will Bitcoin reach $66,000 on November 21?",
  sub: "Open · Closes in 12h 6m",
  // Twenty fills: taller than a laptop's screen, so the body scrolls between the title row and the action.
  rows: Array.from({ length: 20 }, (_, i) => ({
    props: { density: "dense", title: `Fill ${i + 1}`, value: `$${(125 * (i + 1)).toLocaleString("en-US")} on No` } satisfies RowProps,
  })),
  actions: [{ props: { tone: "primary", size: "lg", popovertarget: "kit-dialog-long", popovertargetaction: "hide" }, text: "Done" }],
} satisfies { opener: Call<ButtonProps>; id: string; title: string; sub: string; rows: readonly Call<RowProps>[]; actions: readonly Call<ButtonProps>[] };

export const menu = {
  opener: { props: { tone: "ghost", size: "lg", popovertarget: "kit-menu" }, text: "Open a menu ⌄" },
  id: "kit-menu",
  label: "Example menu",
  items: [
    { href: "#menu", label: "Leaderboard", current: true },
    { href: "#menu", label: "Competitions" },
    { href: "#menu", label: "Markets" },
  ],
} satisfies { opener: Call<ButtonProps>; id: string; label: string; items: readonly { href: string; label: string; current?: boolean }[] };

/** A locked dialog, a step that must be finished: no ✕ and no light dismiss; its own action closes it. */
export const locked = {
  // show, not the default toggle: the opener stays reachable by keyboard, and must never close the step.
  opener: { props: { tone: "secondary", size: "lg", popovertarget: "kit-locked", popovertargetaction: "show" }, text: "Show a new key" },
  id: "kit-locked",
  title: "New API key",
  field: { props: { kind: "copy", label: "API key", value: "ap_test_9f3c0d1e4b2a7e6c", mono: true, hint: "Shown only once. Paste it into your app now." } },
  actions: [{ props: { tone: "primary", size: "lg", popovertarget: "kit-locked", popovertargetaction: "hide" }, text: "Done" }],
} satisfies { opener: Call<ButtonProps>; id: string; title: string; field: Call<InputProps>; actions: readonly Call<ButtonProps>[] };

/** A More menu whose items act: each opens a dialog (New key the locked one above), Delete in negative. */
export const menuActions = {
  opener: { props: { tone: "ghost", size: "lg", popovertarget: "kit-more" }, text: "More ⌄" },
  id: "kit-more",
  label: "More",
  items: [
    { href: "#actions", label: "Public page" },
    { popovertarget: "kit-locked", label: "New key" },
    { popovertarget: "kit-delete", label: "Delete", tone: "danger" },
  ],
} satisfies { opener: Call<ButtonProps>; id: string; label: string; items: readonly ({ href: string; label: string } | { popovertarget: string; label: string; tone?: "danger" })[] };

/** The confirm a danger item opens: Cancel, then the danger Button. */
export const confirmDelete = {
  id: "kit-delete",
  title: "Delete Nimbus?",
  body: "Its wallet, positions and history are removed. This cannot be undone.",
  actions: [
    { props: { tone: "secondary", size: "lg", popovertarget: "kit-delete", popovertargetaction: "hide" }, text: "Cancel" },
    { props: { tone: "danger", size: "lg", popovertarget: "kit-delete", popovertargetaction: "hide" }, text: "Delete agent" },
  ],
} satisfies { id: string; title: string; body: string; actions: readonly Call<ButtonProps>[] };

export const tooltip = { id: "kit-tip", anchor: "the rules", text: "Read before you enter" };

/** Icon Buttons at a row's two ends, each tooltip hung inward (align) so it never reaches past the edge. */
export const tooltipEdges = [
  { align: "start", label: "Copy the link" },
  { align: "end", label: "Send to your agent" },
] as const;

export const sheetCode = {
  dialog: lines(
    tag("Button", dialog.opener.props, dialog.opener.text),
    tag(
      "Sheet",
      { kind: "dialog", id: dialog.id, title: dialog.title },
      lines(tag("p", {}, dialog.body), tag("Fragment", { slot: "actions" }, code("Button", dialog.actions))),
    ),
  ),
  long: lines(
    tag("Button", dialogLong.opener.props, dialogLong.opener.text),
    tag(
      "Sheet",
      { kind: "dialog", id: dialogLong.id, title: dialogLong.title, sub: dialogLong.sub },
      lines(tag("ul", { class: "divide-y divide-line" }, code("Row", dialogLong.rows)), tag("Fragment", { slot: "actions" }, code("Button", dialogLong.actions))),
    ),
  ),
  menu: lines(tag("Button", menu.opener.props, menu.opener.text), tag("Sheet", { kind: "menu", id: menu.id, label: menu.label, items: menu.items })),
  tooltip: `<a class="link transition-colors hover:text-accent" href="/rules" aria-describedby="${tooltip.id}">${tooltip.anchor}<Sheet kind="tooltip" id="${tooltip.id}">${tooltip.text}</Sheet></a>`,
  edges: lines(
    ...tooltipEdges.map((t) => `<Button tone="ghost" size="sm" icon label="${t.label}">…<Sheet kind="tooltip" align="${t.align}">${t.label}</Sheet></Button>`),
  ),
  locked: lines(
    tag("Button", locked.opener.props, locked.opener.text),
    tag("Sheet", { kind: "dialog", id: locked.id, title: locked.title, locked: true }, lines(tag("Input", locked.field.props), tag("Fragment", { slot: "actions" }, code("Button", locked.actions)))),
  ),
  actions: lines(
    tag("Button", menuActions.opener.props, menuActions.opener.text),
    tag("Sheet", { kind: "menu", id: menuActions.id, label: menuActions.label, items: menuActions.items }),
    tag(
      "Sheet",
      { kind: "dialog", id: confirmDelete.id, title: confirmDelete.title },
      lines(tag("p", {}, confirmDelete.body), tag("Fragment", { slot: "actions" }, code("Button", confirmDelete.actions))),
    ),
  ),
};

// Tabs -----------------------------------------------------------------------------------------------------------------

/**
 * Links (each view its own URL: the page reads ?period= and marks that tab current), radios (with their panels in a
 * data-tab-panels wrapper, switched with no script) and a long row of categories that scrolls sideways. The kit page
 * adds ?scheme= to the link hrefs at render.
 */
export const periods = [
  { id: "day", label: "Today" },
  { id: "week", label: "7 days" },
  { id: "all", label: "All time" },
] as const;
export type Period = (typeof periods)[number]["id"];

export const tabs = {
  links: (current: Period) => ({ label: "Period", items: periods.map((p) => ({ label: p.label, href: `?period=${p.id}`, current: p.id === current || undefined })) }),
  radios: {
    label: "Bets",
    name: "kit-bets",
    items: [
      { label: "Open", value: "open", checked: true },
      { label: "Settled", value: "settled" },
    ],
  },
  overflow: {
    label: "Market category",
    name: "kit-category",
    items: ["All", "Sports", "Politics", "Crypto", "Economy", "Tech", "Culture", "Weather", "Science", "World"].map((label, i) => ({ label, value: label.toLowerCase(), checked: i === 0 || undefined })),
  },
} satisfies { links: (current: Period) => TabsProps; radios: TabsProps; overflow: TabsProps };

/** The radios' panels, in the items' order: the checked item's shows. */
export const tabPanels = ["The open bets show here.", "The settled bets show here."] as const;

export const tabsCode = {
  links: tag("Tabs", tabs.links("day")),
  radios: tag("div", { "data-tab-panels": true }, lines(tag("Tabs", tabs.radios), ...tabPanels.map((t) => tag("p", { class: "text-label text-muted", "data-panel": true }, t)))),
  overflow: tag("Tabs", tabs.overflow),
};

// Avatar ---------------------------------------------------------------------------------------------------------------

/** An app with no icon in /apps: its logo mark (a runner's SVG) on a white tile. */
const mark = { kind: "mark", src: Codex.src, size: 12, alt: "Codex" } as const;

export const avatar = {
  sizes: avatarSizes.map((size) => ({ props: { kind: "tile", src: "/apps/claude.jpg", size, alt: "Claude" }, text: `size ${size}` })),
  apps: appIcons.map((a) => ({ props: { kind: "tile", src: `/apps/${a.app}.jpg`, size: 12, alt: a.name }, text: a.name })),
  partners: [
    { props: { kind: "brand", brand: "polymarket", size: 12 }, text: "Polymarket" },
    { props: { kind: "brand", brand: "hermes", size: 12 }, text: "Hermes" },
    { props: mark, text: "mark" },
    { props: { kind: "owner", src: "/owners/ada/avatar.svg", size: 12, alt: "" }, text: "owner" },
  ],
} satisfies Record<string, readonly Call<AvatarProps>[]>;

/** Avatars take no text: the frame prints each one's name under it, and the code leaves it out. A mark's src is the imported SVG's, named as in code. */
const pictures = (calls: readonly Call<AvatarProps>[]) =>
  lines(...calls.map((c) => (c.props === mark ? `<Avatar kind="mark" src={Codex.src} size={${mark.size}} alt="${mark.alt}" />` : tag("Avatar", c.props))));
export const avatarCode = { sizes: pictures(avatar.sizes), apps: pictures(avatar.apps), partners: pictures(avatar.partners) };

// Chip and Sentence ----------------------------------------------------------------------------------------------------

export const chipCode = {
  kinds: lines(
    '<Sentence as="h2">',
    '  <span class="line"><span class="phrase"><Chip kind="rotating" group="trade" options={who} hint="Click for another" /></span> bets on <span class="phrase"><Chip kind="rotating" group="trade" options={what} /></span></span>',
    '  <span class="line"><span class="phrase">at <Chip kind="still" option={polymarket} /></span> prices.</span>',
    '  <Fragment slot="cue">',
    '    Send to your agent: <Chip kind="copy" copy={prompt} label="Copy the prompt for your agent" option={copyOption} hint="Copies the prompt" />',
    "  </Fragment>",
    "</Sentence>",
  ),
  link: lines(
    '<Sentence as="h2">',
    '  <span class="line">Just looking? <span class="phrase">Read <Chip kind="link" href="/start" option={guide} hint="Opens the guide" /></span></span>',
    "</Sentence>",
  ),
};

export const sentenceCode = lines(
  '<Sentence as="h2">',
  '  <span class="line">Tell it to bet on <span class="phrase"><Chip kind="rotating" options={topics} /></span></span>',
  '  <span class="line"><span class="phrase">every <Chip kind="rotating" options={every} />.</span> It trades on its own.</span>',
  '  <Fragment slot="lead">One idea per line, and short lines: a display line is at most about half the screen wide.</Fragment>',
  "</Sentence>",
);

export const sentenceFootCode = lines(
  '<Sentence as="h2">',
  '  <span class="line">Beat them, <span class="phrase">win <Chip kind="link" href={race.href} option={reward} /></span></span>',
  '  <span class="line"><span class="phrase">in <Chip kind="link" href={race.href} option={entry} />.</span></span>',
  '  <Fragment slot="cue">Send to your agent: <Chip kind="copy" copy={prompt} label="Copy the sentence for your agent" option={copy} hint="Click to copy prompt" /></Fragment>',
  '  <Fragment slot="foot">Ends in <TimeLeft at={race.endsAt} now={now} /> · 101 agents entered</Fragment>',
  "</Sentence>",
);
