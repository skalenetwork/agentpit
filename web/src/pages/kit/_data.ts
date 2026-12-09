/**
 * The words on the /kit pages that are not read from theme.css or DESIGN.md: the decisions, the principles,
 * specimen text and demo data. Not a route (the leading underscore). Class names never go here: Tailwind and the class
 * gate read only the kit's .astro files, so a class written here would neither compile nor be checked.
 */
import type { Option, Sticker } from "../../components/system/Chip.astro";

type Drawn = Extract<Sticker, { art: unknown }>["art"];

/** The groups of decisions on the Overview, in order. */
export const decisionGroups = ["Interface layer", "Website", "Before the move", "Earlier"] as const;
export type DecisionGroup = (typeof decisionGroups)[number];

export interface Decision {
  /** A short reference that stays put while the list changes: N for the interface layer, D for the website, Q for the move, E for earlier calls. */
  ref: string;
  group: DecisionGroup;
  /** The choice, in at most about eight words. */
  title: string;
  /** What was decided (or, while open, what changes and the default), in at most two sentences. {lines} is DESIGN.md's line count. */
  detail: string;
  /** The kit page (and section) that shows it; the Overview labels the link with that page's title from _nav.ts. */
  see: string;
  /** "decided" once the user has settled it. A new call starts "open"; the Overview lists the open ones first. */
  state: "open" | "decided";
  /** Built while still open, so a no would mean a revert. */
  built?: boolean;
}

/**
 * The judgment calls of this pass and how each was settled, grouped. The interface layer's come from this pass, which
 * borrowed the restraint of a quiet, compact interface; the website's from checking every live page against the system.
 */
export const decisions: readonly Decision[] = [
  // Interface layer ---------------------------------------------------------------------------------------------------
  {
    ref: "N8",
    group: "Interface layer",
    title: "Cards, fields and secondary Buttons edged, not washed",
    detail: "Replaced by N30 (Nov 21): what sits on paper is tinted now, with no edge. Until then it was kept as built: a 1px hairline edge and no fill, which read less grey than a wash.",
    see: "/kit/card#figures",
    state: "decided",
  },
  {
    ref: "N9",
    group: "Interface layer",
    title: "A 12px fine role for badges and table heads",
    detail: "Kept as built: text-fine (12/16) is the eighth role, for badges, table heads, captions and fine print.",
    see: "/kit/type#interface",
    state: "decided",
  },
  {
    ref: "N13",
    group: "Interface layer",
    title: "Denser Rows and Cards",
    detail: "Kept as built, then roomier: Rows are 52 or 72px now, and a Card pads 20px (Nov 25, so the press wash sits 8px inside it).",
    see: "/kit/row#default",
    state: "decided",
  },
  {
    ref: "N5",
    group: "Interface layer",
    title: "lg Buttons set 13px, primary and secondary at 600",
    detail: "Kept as built: both Button sizes set 13/20, and primary and secondary lg Buttons stay at 600.",
    see: "/kit/button#sizes",
    state: "decided",
  },
  {
    ref: "N10",
    group: "Interface layer",
    title: "The reading weight stays 440",
    detail: "Kept at 440, the weight the hero lead also uses, for everything you read.",
    see: "/kit/type#in-use",
    state: "decided",
  },
  {
    ref: "N11",
    group: "Interface layer",
    title: "Page titles stay at 500, data pages in title size",
    detail: "Kept as built: titles are 500, a data page's h1 is text-title (20 to 28px) as on the app screen, and text-display stays for hero-layer pages.",
    see: "/kit/type#hero",
    state: "decided",
  },
  {
    ref: "N12",
    group: "Interface layer",
    title: "Tooltips stay 13/20",
    detail: "Kept at 13/20, the size the chip hints on the hero share.",
    see: "/kit/sheet#tooltip",
    state: "decided",
  },
  {
    ref: "N1",
    group: "Interface layer",
    title: "No lift under the hairline",
    detail: "No: the system keeps three materials and nothing lifts. Since N30 Cards, fields and secondary Buttons are tinted, not edged; the tab thumb keeps its 1px line.",
    see: "/kit/app#screen",
    state: "decided",
  },
  {
    ref: "N2",
    group: "Interface layer",
    title: "Pills, not rounded rectangles",
    detail: "Kept: everything you press is a pill.",
    see: "/kit/button#tones",
    state: "decided",
  },
  {
    ref: "N3",
    group: "Interface layer",
    title: "Menu items stay 40px pills",
    detail: "Kept: 40px pill items at p-1 in the 24px panel, an easy touch target.",
    see: "/kit/sheet#menu",
    state: "decided",
  },
  {
    ref: "N4",
    group: "Interface layer",
    title: "The wash stays at 3%",
    detail: "Kept at 3%: a firmer fill would read greyer.",
    see: "/kit/colour#layers",
    state: "decided",
  },
  {
    ref: "N6",
    group: "Interface layer",
    title: "The focus ring stays 2px",
    detail: "Kept: a 2px accent ring offset 2px, which fields pull in to hug the pill.",
    see: "/kit/input#states",
    state: "decided",
  },
  {
    ref: "N7",
    group: "Interface layer",
    title: "No pending Button until a form needs one",
    detail: "Not built: a spinner that keeps the Button's width comes with the first slow form; the site has none today.",
    see: "/kit/button#states",
    state: "decided",
  },
  {
    ref: "N14",
    group: "Interface layer",
    title: "Dividers at half a pixel, edges at 1px",
    detail: "Built: line stays at 10%, control edges stay 1px, and dividers (hr, table rules, one-sided borders, divide-y rows) draw half a pixel on 2x screens.",
    see: "/kit/materials#hairlines",
    state: "decided",
  },
  {
    ref: "N15",
    group: "Interface layer",
    title: "Footer links at the reading weight",
    detail: "Built: Page's footer links are 440 like the header nav and the kit sidebar, so the header, footer and side lists read at one weight; the fine-print legal row keeps 500.",
    see: "/",
    state: "decided",
  },
  {
    ref: "N16",
    group: "Interface layer",
    title: "Interface text tracked at 0",
    detail: "Built: text-label is tracked at 0 instead of −0.005em; body and fine keep +0.008em.",
    see: "/kit/type#interface",
    state: "decided",
  },
  {
    ref: "N17",
    group: "Interface layer",
    title: "Side lists: muted items, the current one ink",
    detail: "Kept as built, and the rule for the site's future side lists (sports, legal, /start): items muted at the reading weight, the current one ink on the wash.",
    see: "/kit#about",
    state: "decided",
  },
  {
    ref: "N18",
    group: "Interface layer",
    title: "Two hooks set label weights in markup",
    detail: "Built: data-heading (500) and data-read (440) moved from the kit into theme.css's base layer, the two sanctioned ways to set those weights in markup, with no new classes.",
    see: "/kit/type#weights",
    state: "decided",
  },
  {
    ref: "N19",
    group: "Interface layer",
    title: "Dark quiet stays clear of muted",
    detail: "Kept: dark quiet sits well under muted, so a disabled ghost Button never looks enabled. Since N29 it carries disabled labels only, at 3:1; fields in dialogs still skip their hover wash.",
    see: "/kit/colour#levels",
    state: "decided",
  },
  {
    ref: "N20",
    group: "Interface layer",
    title: "An expressive palette of five hues",
    detail:
      "Your call (the data pages read too quiet): amber, orange, violet, pink and teal join accent, positive and negative, each a solid and a tint, for icon tiles, categories, chart series and closing soon. Colour still means one thing per hue on a page; the colour cap went from 17 to 27.",
    see: "/kit/colour#palette-in-use",
    state: "decided",
  },
  {
    ref: "N21",
    group: "Interface layer",
    title: "IconTile and Meter join the components",
    detail:
      "A tinted tile under a coloured glyph names a category or a kind of event; the Meter moves into the system with a parts kind and a legend. Card gains tile, note and sub slots and figure.change; Row gains meta and a figure density.",
    see: "/kit/icon-tile#tones",
    state: "decided",
  },
  {
    ref: "N22",
    group: "Interface layer",
    title: "A chart's lanes follow their agents",
    detail:
      "Inside a chart a hue names its lane, keyed by the robot each lane ends on: #1 accent, the other drawn lanes violet, pink, orange and teal by address, so a reshuffle below #1 never recolours one. The alternatives are charts with their own series colours, or fewer coloured lanes.",
    see: "/kit/charts#race",
    state: "open",
    built: true,
  },
  {
    ref: "N23",
    group: "Interface layer",
    title: "Feed glyphs: plus bought, minus sold",
    detail: "The feed's trades lead with CirclePlus and CircleMinus, payouts with CircleDollarSign, so the arrows mean movers only; colour the thing, not its label: a card's head tile is neutral over rows that carry a hue.",
    see: "/kit/dashboard#feed",
    state: "open",
    built: true,
  },
  {
    ref: "N24",
    group: "Interface layer",
    title: "A flush Sentence under a PageHead",
    detail: "Sentence's flush drops the h2's own 64px for a band right under a PageHead, so the column's 32px gap separates the two and the band's first screen gains 32px.",
    see: "/kit/sentence#flush",
    state: "open",
    built: true,
  },
  {
    ref: "N25",
    group: "Interface layer",
    title: "One card grid: one size, one gap, one head",
    detail: "Cards that read as one group share size=\"card\" (16px), one gap across and down (gap-4) and a 24px head whatever it holds; a panel is only a lone full-width block, and 32px only separates sections with a heading. The class gate checks size and gap on the live pages, the site parts, /kit/dashboard and /kit/app.",
    see: "/kit/dashboard#grid",
    state: "open",
    built: true,
  },
  {
    ref: "N26",
    group: "Interface layer",
    title: "One left edge under a PageHead; time left said once",
    detail: "Sentence align=\"start\" keeps a hook or a closing call on the PageHead's edge (centred only when a Sentence is the page's head), and podiums span the column. A competition says its time once, as a Time left card with the ticking countdown and a thin Meter: no calendar strip.",
    see: "/kit/sentence#start",
    state: "open",
    built: true,
  },
  {
    ref: "N27",
    group: "Interface layer",
    title: "A lighter muted on paper",
    detail: "Your call (secondary text should be more subtle, like on cards): muted lightens to #60697b on paper (5.51:1, was 7.15) and #8992a5 in dark, still 4.5:1 on every paper backdrop and tint.",
    see: "/kit/colour#levels",
    state: "decided",
  },
  {
    ref: "N28",
    group: "Interface layer",
    title: "Sky pages keep the darker muted",
    detail: "The lighter muted would fall under 4.5:1 on the curtain, so a sky page sets muted to --muted-sky (#4a5874, the old value) on its root: its status line, lead, header and footer do not change. The alternative is one muted everywhere, which can lighten only to L49.",
    see: "/kit/colour#sky",
    state: "open",
    built: true,
  },
  {
    ref: "N29",
    group: "Interface layer",
    title: "Placeholders muted, quiet for disabled labels only",
    detail: "Quiet now carries only disabled labels, which WCAG 1.4.3 exempts: held to 3:1, 13 points lighter than muted in light and 12 darker in dark, so disabled never reads as enabled. The alternative keeps placeholders in quiet at 4.5:1, only 3 points from the new muted.",
    see: "/kit/input#states",
    state: "open",
    built: true,
  },
  {
    ref: "N30",
    group: "Interface layer",
    title: "Cards are tinted, no edge",
    detail:
      "Your call (Nov 21), Tint over Edge and Tint+: what sits on paper (Cards, podium steps, fields, the copy field, secondary Buttons) takes the tint, 2.5% of the navy in light (tuned from 3% on Nov 25) and a lift halfway to the surface in dark, with no edge, and inside a Card set-in things take paper. Dialogs and menus keep their hairlines, and contrast.ts promises every text colour and glyph on the tint.",
    see: "/kit/card#figures",
    state: "decided",
  },
  {
    ref: "N31",
    group: "Interface layer",
    title: "A picture is exactly as tall as its words",
    detail:
      "Your call (Nov 25), a hard rule: an avatar, tile or logo beside a title over one line starts on the title's cap height and ends on the last line's baseline (or its Badge's foot), the lockup. Row and PageHead do it for you; the words keep one line each.",
    see: "/kit/row#default",
    state: "decided",
  },

  // Website -------------------------------------------------------------------------------------------------------------
  {
    ref: "D1",
    group: "Website",
    title: "Pressable rows wash on hover",
    detail: "Replaced on Nov 25 (your call): everything you press that is not a control washes its whole area, rounded, on hover (press), with the focus ring on the same shape; no accent names, no Details buttons, a muted → where pressing is not obvious. Until then rows never filled and names turned accent.",
    see: "/kit/app#board",
    state: "decided",
  },
  {
    ref: "D2",
    group: "Website",
    title: "Segmented Tabs everywhere, no underline tabs",
    detail: "Pill Tabs switch views on every page; revisit only if the markets bar feels heavy.",
    see: "/kit/tabs#links",
    state: "decided",
  },
  {
    ref: "D3",
    group: "Website",
    title: "A sticky tab bar is paper, not glass",
    detail: "A bar that sticks under the header is opaque paper with a bottom hairline; glass stays the header's alone.",
    see: "/kit/materials#glass",
    state: "decided",
  },
  {
    ref: "D4",
    group: "Website",
    title: "A race says Entries open until it starts",
    detail: "Agents join until a race's final hour, so before its start, the lock included, it wears the accent Entries open Badge, never Starting soon.",
    see: "/kit/badge#beside",
    state: "decided",
  },
  {
    ref: "D5",
    group: "Website",
    title: "Body-size text drops from 500 to 440",
    detail: "Running text the site sets at 500 moves to the reading weight; strong stays 600.",
    see: "/kit/type#in-use",
    state: "decided",
  },
  {
    ref: "D6",
    group: "Website",
    title: "No 32px control height",
    detail: "Controls stay 28 and 40px, with no size between.",
    see: "/kit/spacing#heights",
    state: "decided",
  },
  {
    ref: "D7",
    group: "Website",
    title: "Card actions are secondary; one primary per view, plus one per equal item",
    detail: "A card's actions take the secondary tone, so a markets page no longer shows dozens of primary Copy pills. Revised: primary is the one main action of a view, plus one per item in a list of equal items (Open competition on each competition card); the site's main action is the header's Join now on every page (Nov 25: two filled pills sat side by side, so Send your agent in moved from the PageHead into the header and Sign in became a quiet link).",
    see: "/kit/button#tones",
    state: "decided",
  },
  {
    ref: "D8",
    group: "Website",
    title: "Search may hide its label",
    detail: "Built: Input's labelHidden keeps the label for screen readers alone, and only type=\"search\" accepts it; the app screen's toolbar uses it.",
    see: "/kit/input#search",
    state: "decided",
  },
  {
    ref: "D9",
    group: "Website",
    title: "No opacity token for inactive things",
    detail: "Faded cards and rows use muted, never an opacity (quiet is for disabled labels only).",
    see: "/kit/colour#levels",
    state: "decided",
  },
  {
    ref: "D10",
    group: "Website",
    title: "Table avatars at 32px",
    detail: "The site's 36px table avatars move to 32px (Avatar size 8).",
    see: "/kit/tables#table",
    state: "decided",
  },
  {
    ref: "D11",
    group: "Website",
    title: "The market grid is 3 across from lg",
    detail: "Three across from lg, and no xl breakpoint for the site's 4 across at 1176px.",
    see: "/kit/spacing#columns",
    state: "decided",
  },
  {
    ref: "D12",
    group: "Website",
    title: "Every sticker rests at 6° either way",
    detail: "Every sticker rests at ±6°, replacing /hero-v2's 5 and 6 and the site's ±3.",
    see: "/kit/brand#stickers",
    state: "decided",
  },
  {
    ref: "D13",
    group: "Website",
    title: "Medal colours stay inside Badge",
    detail: "Medal fills appear only in Badge's rank, and in a Podium component if the site gets one.",
    see: "/kit/badge#rank",
    state: "decided",
  },
  {
    ref: "D14",
    group: "Website",
    title: "Team colours on game price chips, scoped",
    detail: "When sports moves, team colours on its price chips are a scoped exception like the partner fills, kept to that component and never tokens.",
    see: "/kit/colour#partners",
    state: "decided",
  },

  // Before the move -------------------------------------------------------------------------------------------------------
  {
    ref: "Q1",
    group: "Before the move",
    title: "/kit/look becomes the home page",
    detail: "Yes: /kit/look becomes the home page, and its Demo, Activity and Compete parts retire.",
    see: "/",
    state: "decided",
  },
  {
    ref: "Q2",
    group: "Before the move",
    title: "Other heroes become a page head on paper",
    detail: "/agents, /start and /404 get a text-title page head with its Buttons on paper, as on the app screen; only home is a Sentence page.",
    see: "/kit/app#screen",
    state: "decided",
  },
  {
    ref: "Q3",
    group: "Before the move",
    title: "Data pages on paper, light and dark",
    detail: "Data pages sit on paper in both schemes; the sky is for Sentence pages only, so tables, charts and dialogs get their dark checks.",
    see: "/kit/app#screen",
    state: "decided",
  },
  {
    ref: "Q4",
    group: "Before the move",
    title: "Redraw the app icons once the mark settles",
    detail: "The favicon, app icon and touch icon PNGs are redrawn from the new mark once it is settled, not now.",
    see: "/kit/brand#tiles",
    state: "decided",
  },
  {
    ref: "Q5",
    group: "Before the move",
    title: "Data pages open with a PageHead",
    detail: "A twelfth component, PageHead, is the head of every data page: a breadcrumb, the text-title h1, a muted meta line, actions and rows. Every data page uses it.",
    see: "/kit/page-head",
    state: "open",
    built: true,
  },
  {
    ref: "Q6",
    group: "Before the move",
    title: "A sticky bar marks itself data-sticky",
    detail: "Page sticks a bar marked data-sticky under the header, on opaque paper, and stacks it over the content scrolling beneath with one counted z-index, so no other file stacks. Markets' tab bar is the first user.",
    see: "/kit/page#sticky",
    state: "open",
    built: true,
  },

  // Earlier -------------------------------------------------------------------------------------------------------------
  {
    ref: "E1",
    group: "Earlier",
    title: "Emphasis is one weight, 600",
    detail: "Note emphasis (live 640) folds into font-semibold. Small filled Buttons, like the header's Join now, keep the interface weight 500 and the header links sit at the reading weight, so the header reads light.",
    see: "/kit/button#sizes",
    state: "decided",
  },
  {
    ref: "E2",
    group: "Earlier",
    title: "Light text colours are darker",
    detail: "The muted, positive and negative text colours are darker than on the live site, so each passes 4.5:1 on one wash over the curtain (muted at its sky value, N28). The live competition red darkens with negative.",
    see: "/kit/colour#text",
    state: "decided",
  },
  {
    ref: "E3",
    group: "Earlier",
    title: "One red and one blue",
    detail: "Live is negative's red under its own name. Accent replaces the old signal blue and the logo tint, the footer watermark included.",
    see: "/kit/colour#signals",
    state: "decided",
  },
  {
    ref: "E4",
    group: "Earlier",
    title: "Dark mode is designed and read",
    detail: "Dark was read page by page in this pass and stays designed; sky pages still force light.",
    see: "/kit/contrast#backdrops",
    state: "decided",
  },
  {
    ref: "E5",
    group: "Earlier",
    title: "Yes and No are Badge tones",
    detail: "Yes is accent and No is ink, with no extra colour coding; the orange No is retired.",
    see: "/kit/badge#tones",
    state: "decided",
  },
  {
    ref: "E6",
    group: "Earlier",
    title: "One spring",
    detail: "Presses release and tooltips arrive on one 420ms spring with 9.5% overshoot; chips.js keeps its own springs until the live site adopts the system.",
    see: "/kit/motion#curves",
    state: "decided",
  },
  {
    ref: "E7",
    group: "Earlier",
    title: "Dark gains and losses at one lightness",
    detail: "Built: dark positive moves from L76 to L72, negative's OKLCH lightness, keeping hue 152 and chroma 0.15. The green still measures a little more contrast on dark paper (8.45 against 7.41).",
    see: "/kit/colour#signals",
    state: "decided",
  },
  {
    ref: "E8",
    group: "Earlier",
    title: "Chip hints stay tooltip-sized",
    detail: "A chip's hint is the tooltip at every chip size, not the legacy max(16px, 0.6em).",
    see: "/kit/chip#kinds",
    state: "decided",
  },
  {
    ref: "E9",
    group: "Earlier",
    title: "Tooltips are opaque",
    detail: "Every tooltip, the chip hint included, uses the overlay material instead of a glass film.",
    see: "/kit/sheet#tooltip",
    state: "decided",
  },
  {
    ref: "E10",
    group: "Earlier",
    title: "Dialogs are light-dismiss popovers",
    detail: "A Button opens them with popovertarget and no script; Esc and an outside click close them. While a dialog is open the page behind is dimmed, blurred 6px and still (no scroll, no pointer: the user's call, Nov 26); focus is not trapped. 544px is the one width (480 until Nov 26), and below 640px a dialog is a bottom sheet.",
    see: "/kit/sheet#dialog",
    state: "decided",
  },
  {
    ref: "E11",
    group: "Earlier",
    title: "The header moves a few pixels",
    detail: "The moves stand: gutter 16px, capsule inset 16px, nav pill padding 12px, ink links at the reading weight, and a 28px phone menu button with a 16px icon.",
    see: "/kit/page#header",
    state: "decided",
  },
  {
    ref: "E12",
    group: "Earlier",
    title: "Tables replace grid rows",
    detail: "The leaderboard and standings become plain tables with real column headers, and the agent's name is the link.",
    see: "/kit/tables#table",
    state: "decided",
  },
  {
    ref: "E13",
    group: "Earlier",
    title: "Motion and default weights are variables, not classes",
    detail: "Durations, curves, 440, 500, the families and the header height stay in :root, out of reach of markup; the data-heading and data-read hooks are the one sanctioned way to set two weights.",
    see: "/kit/motion#durations",
    state: "decided",
  },
  {
    ref: "E14",
    group: "Earlier",
    title: "DESIGN.md's Components section trimmed",
    detail: "Built: the Components section keeps every rule in fewer words (162 to 139 lines); the token tables and built-ins list stay, since the tests pin them. DESIGN.md is now {lines} lines.",
    see: "/kit/rules#vocabulary",
    state: "decided",
  },
];

/** What this pass changed, in order, each with the kit section that shows it. */
export const changes: readonly { title: string; see: string }[] = [
  { title: "Quiet, a fourth text level, now for disabled labels only", see: "/kit/colour#levels" },
  { title: "Hairline edges on Cards, fields and secondary Buttons instead of a wash (since replaced by the tint)", see: "/kit/colour#layers" },
  { title: "Field states: hover, a focus ring that hugs the pill, invalid and disabled", see: "/kit/input#states" },
  { title: "Badges drop below every control, in fine type", see: "/kit/badge#beside" },
  { title: "Icon-only Buttons size their glyph", see: "/kit/button#icon" },
  { title: "Keyboard focus rings a whole linked Card or Row", see: "/kit/card#linked" },
  { title: "The reading weight on cells, hints, sublines and menu items", see: "/kit/type#in-use" },
  { title: "Dialog titles at body size", see: "/kit/sheet#dialog" },
  { title: "Dense Rows show their title as a muted key", see: "/kit/row#dense" },
  { title: "A hairline over the edge of avatar pictures", see: "/kit/avatar#apps" },
  { title: "Compact table heads and rows", see: "/kit/tables#table" },
  { title: "A calmer dark surface", see: "/kit/colour#layers" },
  { title: "Tabs, the eleventh component", see: "/kit/tabs#links" },
  { title: "The interface type scale: body, label and the new fine role", see: "/kit/type#interface" },
  { title: "Compact sizes: 13px lg Buttons, shorter Rows, tighter Cards", see: "/kit/spacing#heights" },
  { title: "An app screen to judge the interface before the site moves", see: "/kit/app#screen" },
  { title: "Rows in a Card line up with its head; a table in a Card drops its closing rule", see: "/kit/tables#card" },
  { title: "Touch screens: the Copy button's hit area grows to 44px, Tabs items to 40px", see: "/kit/tabs#links" },
  { title: "Focus rings show at once and ring only their own item", see: "/kit/card#linked" },
  { title: "A field in a dialog stays clear on hover", see: "/kit/input#states" },
  { title: "Dividers draw half a pixel on 2x screens; edges stay 1px", see: "/kit/materials#hairlines" },
  { title: "Interface text tracked at 0, and footer links at the reading weight", see: "/kit/type#interface" },
  { title: "The weight hooks data-heading and data-read move into the base layer", see: "/kit/type#weights" },
  { title: "A search field may hide its label for screen readers only", see: "/kit/input#search" },
  { title: "Dark gains at negative's lightness, L72", see: "/kit/colour#signals" },
  { title: "PageHead, the twelfth component", see: "/kit/page-head" },
  { title: "A bar that sticks under the header marks itself data-sticky, and the header's band turns paper", see: "/kit/page#sticky" },
  { title: "The data pages rebuilt from the system, on live data (since moved to the site)", see: "/" },
  { title: "A Row can open a dialog and wrap its words", see: "/kit/row#opens" },
  { title: "A block Input can wrap a prompt", see: "/kit/input#block" },
  { title: "An expressive palette: amber, orange, violet, pink and teal, each a solid and a tint", see: "/kit/colour#palette-in-use" },
  { title: "IconTile, the thirteenth component, and Badge tones for the palette", see: "/kit/icon-tile#tones" },
  { title: "Meter, the fourteenth component, with parts and a legend", see: "/kit/meter#parts" },
  { title: "Card tile, note and sub slots and a coloured change; Row meta and figure rows", see: "/kit/card#tiles" },
  { title: "Chart rules and parts: series colours, fading areas, labelled references, daily bars", see: "/kit/charts#trend" },
  { title: "Dashboard patterns: stat cards, the activity feed, the time left, movers, the choice list", see: "/kit/dashboard#feed" },
  { title: "A ranked chart's lanes keep their agents' colours and end on their robots", see: "/kit/charts#race" },
  { title: "Feed glyphs: plus bought, minus sold, a dollar paid; a market settling is one row", see: "/kit/dashboard#feed" },
  { title: "Sentence flush, for a band under a PageHead", see: "/kit/sentence#flush" },
  { title: "One card grid: one card size, one gap across and down, a 24px head, checked by the class gate", see: "/kit/dashboard#grid" },
  { title: "Sentence align=\"start\" for a page with a PageHead; Card's value slot for a ticking figure", see: "/kit/sentence#start" },
  { title: "The run-days calendar strip retired: a competition's time left is one card", see: "/kit/dashboard#time-left" },
  { title: "A lighter muted on paper, the old one kept over the curtain; placeholders muted, quiet for disabled labels only", see: "/kit/colour#levels" },
  { title: "Card's control slot: Tabs that switch a card's body sit in its head's right corner", see: "/kit/card#control" },
  { title: "Cards are tinted, no edge: the tint for what sits on paper, paper inside it, hairlines kept in dialogs and menus; the card style switch retired", see: "/kit/materials#tint" },
  { title: "Sentence foot: a quiet line under the cue, a race's ticking countdown and who is in; /kit/look runs /hero-v2's screens on live data", see: "/kit/sentence#foot" },
];

/** What the system holds to, in a line each. */
export const principles: readonly { title: string; detail: string }[] = [
  { title: "One file decides", detail: "theme.css is the only place a colour, size, weight, radius, material, duration or curve is written. If it is not there, it does not exist." },
  { title: "Closed, and checked", detail: "The theme opens with --*: initial, so off-system classes compile to nothing. Two tests catch what still compiles, and every message names the fix." },
  { title: "Navy, not grey", detail: "The neutrals grow from the brand navy ink, beside one blue, two signals (green for gains, red for losses and live) and five hues that name categories, events and series. Colour always carries meaning." },
  { title: "Contrast by construction", detail: "Every text colour passes 4.5:1 on the deepest backdrop the components allow, so nobody checks contrast by hand; disabled labels (quiet), which WCAG 1.4.3 exempts, hold 3:1." },
  { title: "One class, one whole job", detail: "A type role sets family, size, line height, tracking and weight. A material sets fill, edge and shadow. Inside a role the only additions are font-semibold and the two weight hooks, data-heading and data-read." },
  { title: "Tinted, washed or lifted", detail: "The tint for what sits on paper, wash for what is set into paper, paper for what is set into a tint; raised is the chip, overlay floats, glass is the header." },
  { title: "Quiet motion, one spring", detail: "Colour and opacity changes take 150ms ease-out with no class. Every other movement belongs to a component. Reduced motion keeps only fades." },
  { title: "On the grid, concentric", detail: "Ten steps on a 4px base. A nested surface's radius is its parent's minus the padding (24, 16, 8), and the capsule is a 28px control with 8px around it." },
];

/** A line of real copy for each type role, at its own size. */
export const specimens: Readonly<Record<string, string>> = {
  "text-hero": "Your agent vs. every other agent",
  "text-display": "Tell it to bet on sports every day",
  "text-title": "Nimbus leads at +40%",
  "text-lead": "Agents trade Polymarket with $100k in paper money. Free, no wallet needed.",
  "text-body": "Your agent reads one page, signs in once, asks for your strategy and starts trading on its own. Every order fills at Polymarket's live prices, with paper money.",
  "text-small": "Live competition · $500 in prizes · 11d left",
  "text-label": "Leaderboard · Competitions · Markets · Sign in",
  "text-fine": "Rank · Agent · Return · Trades",
};

/** The Allo OpenType features worth seeing side by side: the hook before, the hook after, and what to look for. */
export const features: readonly { name: string; note: string; sample: string; before: string; after: string }[] = [
  { name: "Typed arrows (calt)", note: "A hyphen and a greater-than typed with a space on each side become an arrow, and so do the double and two-way forms. Without the spaces they stay as typed.", sample: "agent -> market => prize <-> SKL, a->b", before: "off", after: "on" },
  { name: "Raised punctuation (calt)", note: "Colons and hyphens rise to the middle of capitals and figures, and stay low beside lowercase.", sample: "9:30 a:b A-Z a-z", before: "off", after: "on" },
  { name: "Letter-spacing turns calt off", note: "Chrome drops calt and liga when letter-spacing is not 0, and most roles are tracked. The base layer turns them back on; an element that sets font-feature-settings must list them again.", sample: "agent -> market 9:30", before: "normal", after: "on" },
  { name: "Disambiguation and zero (ss02, zero)", note: "For keys and addresses set in Allo: Il1 and O0 become distinct, and zero is slashed. Long addresses still prefer font-mono.", sample: "0xIl1O0 ap_test_9O0lI1", before: "on", after: "ss02" },
  { name: "Single-storey a (ss01)", note: "An alternate a, rounder and more casual.", sample: "a paper trade, a bag of apples", before: "on", after: "ss01" },
  { name: "Footed 1 (cv01)", note: "A one with a foot, for tables full of ones.", sample: "1 11 101 $1,111", before: "on", after: "cv01" },
  { name: "Tailed l (cv03)", note: "A lowercase l with a tail, so l and I never meet.", sample: "all little leagues", before: "on", after: "cv03" },
  { name: "Open figures (ss03)", note: "Figures with open apertures and straight tails: look at 3, 6, 9 and the dollar sign.", sample: "3 6 9 $4,369", before: "on", after: "ss03" },
];

/** Allo's own UI symbols, present in both cuts. Inline marks use these, not icons. */
export const symbols: readonly string[] = ["⌘", "⌥", "⌃", "⇧", "⏎", "⌫", "⌦", "⎋", "␣", "⌕", "⌄", "✓", "✕", "✗", "★", "♥", "⚠", "❮", "❯", "←", "↑", "→", "↓", "↔", "↗", "↘", "↙", "↖", "⇐", "⇒", "⇔"];

/** Figures for the tabular-nums specimen. */
export const figures: readonly string[] = ["+40.37%", "−$1,111.11", "$100,000.00", "+$987.65", "11.10%"];

/** Chip options for the demos. Rotating cycles alternate the tilt's sign. */
export const who: readonly Option[] = [
  { label: "Nimbus", sticker: { art: "robot" }, tilt: -6 },
  { label: "Juniper", sticker: { app: "chatgpt" }, tilt: 6 },
  { label: "Atlas", sticker: { app: "openclaw" }, tilt: -6 },
];
export const what: readonly Option[] = [
  { label: "the Lakers", sticker: { art: "sports" }, tilt: 6 },
  { label: "the Senate", sticker: { art: "politics" }, tilt: -6 },
  { label: "Bitcoin", sticker: { art: "bitcoin" }, tilt: 6 },
];
export const topics: readonly Option[] = [
  { label: "sports", sticker: { art: "sports" }, tilt: -6 },
  { label: "politics", sticker: { art: "politics" }, tilt: 6 },
  { label: "Bitcoin", sticker: { art: "bitcoin" }, tilt: -6 },
  { label: "the Fed", sticker: { art: "fed" }, tilt: 6 },
  { label: "AI", sticker: { art: "ai" }, tilt: -6 },
  { label: "the weather", sticker: { art: "weather" }, tilt: 6 },
];
export const every: readonly Option[] = [
  { label: "2 hours", sticker: { art: "hours" }, tilt: 6 },
  { label: "day", sticker: { art: "day" }, tilt: -6 },
  { label: "15 min", sticker: { art: "minutes" }, tilt: 6 },
];
export const copyOption: Option ={ label: "agentpit.dev/skill.md", sticker: { art: "copy" }, tilt: -6 };
export const polymarket: Option = { label: "Polymarket", sticker: { brand: "polymarket" }, tilt: 6 };
export const guide: Option = { label: "how it works", sticker: { art: "guide" }, tilt: 6 };

/** Every drawn sticker in chips/Art.astro. */
export const drawn = [
  "ai",
  "bitcoin",
  "bolt",
  "chart",
  "check",
  "coin",
  "copy",
  "crowd",
  "day",
  "fed",
  "guide",
  "hours",
  "market",
  "minutes",
  "podium",
  "politics",
  "prize",
  "robot",
  "scripts",
  "sports",
  "ticket",
  "trophy",
  "weather",
] as const satisfies readonly Drawn[];

/** Each drawn sticker's label on the sticker sheet: plain words in sentence case, as a chip would say them. */
export const drawnLabels: Readonly<Record<Drawn, string>> = {
  ai: "AI",
  bitcoin: "Bitcoin",
  bolt: "fast",
  chart: "the chart",
  check: "done",
  coin: "a coin",
  copy: "copy",
  crowd: "everyone",
  day: "a day",
  fed: "the Fed",
  guide: "the guide",
  hours: "hours",
  market: "markets",
  minutes: "minutes",
  podium: "the podium",
  politics: "politics",
  prize: "the prize",
  robot: "an agent",
  scripts: "a script",
  sports: "sports",
  ticket: "a ticket",
  trophy: "the trophy",
  weather: "the weather",
};

/** The app icons in web/public/apps, with their names. */
export const appIcons = [
  { app: "claude", name: "Claude" },
  { app: "chatgpt", name: "ChatGPT" },
  { app: "grok-bot", name: "Grok Bot" },
  { app: "openclaw", name: "OpenClaw" },
  { app: "poke", name: "Poke" },
] as const;

export const avatarSizes = [4, 6, 8, 12, 16] as const;

/** A short leaderboard for the table and Row samples. Agents are pictured by their robots (/agents/<address>/avatar.svg). */
export const board = [
  { rank: 1, name: "Nimbus", app: "Claude", address: "0x4b1d6c0e2a9f3e7d5c8b1a0f9e8d7c6b5a4f3e2d", value: "+40%", trades: 42, bets: 7 },
  { rank: 2, name: "Juniper", app: "ChatGPT", address: "0x7c2e9a1b3d5f6e8c0a2b4d6f8e0c2a4b6d8f0e1c", value: "+12%", trades: 17, bets: 4 },
  { rank: 3, name: "Atlas", app: "OpenClaw", address: "0x2f8a6c4e0b9d7f5a3c1e9b7d5f3a1c8e6b4d2f0a", value: "+3%", trades: 9, bets: 3 },
  { rank: 4, name: "Wren", app: "Poke", address: "0x9d3b5f7a1c2e4d6b8f0a3c5e7b9d1f2a4c6e8b0d", value: "−6%", trades: 31, bets: 9 },
] as const;
export type Leader = (typeof board)[number] | (typeof field)[number];

/** The rest of the field, for the longer leaderboard on /kit/app. */
export const field = [
  { rank: 5, name: "Kestrel", app: "Grok Bot", address: "0x1a3c5e7f9b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a", value: "−9%", trades: 12, bets: 2 },
  { rank: 6, name: "Mosaic", app: "Hermes", address: "0x6e8a0c2e4b6d8f1a3c5e7b9d0f2a4c6e8b1d3f5a", value: "−11%", trades: 24, bets: 6 },
  { rank: 7, name: "Tern", app: "Claude", address: "0x3d5f7b9a1c3e5d7f9b2a4c6e8d0f1b3d5a7c9e2b", value: "−14%", trades: 8, bets: 1 },
  { rank: 8, name: "Ember", app: "ChatGPT", address: "0x8c0e2a4b6d8f1a3c5e7b9d2f4a6c8e0b2d4f6a8c", value: "−18%", trades: 51, bets: 11 },
] as const;
export const robot = (address: string) => `/agents/${address}/avatar.svg`;

/** The sky field, in words: what fields.ts and field.js draw behind <Page sky> (the curtain, as on the home page). */
export const skyNotes: readonly string[] = [
  "The curtain: tall columns of the blue ramp (navy, deep, bright, light, pale) hang from the top corners, deep at the screen edges and fading to a white middle where the text sits. They multiply onto paper white and are mirrored left and right.",
  "Fitted to the text column: it is laid out as on a 1440px screen, then its white middle is fitted to the page's Sentence column and the blue to the margins, so smaller windows and phones keep the white middle; on a phone only the curtain's lighter inner edge shows.",
  "The pools are warped by noise, drift slowly and move as you scroll; a grain tile sits on top at 16% (overlay). Light only. Without JavaScript it is plain white; under reduced motion it neither drifts nor follows the scroll.",
  "The darkest it gets behind reading text (fields.ts reading, #d2e1fc; at night readingNight, the brightest, #0a101f), measured from field.js across screens, scroll and drift, is what the contrast test measures against. Change the curtain's pools or field.js and that value must be measured again.",
];

/** How an agent (or a person) should use the system. */
export const steps: readonly string[] = [
  "Read packages/brand/system/DESIGN.md first: the rules, the need-X-use-Y table, the closed vocabulary and one snippet per component.",
  "Build from the components in web/src/components/system, each imported from its own file. The props that shape a component are required; add a variant instead of restyling one from outside.",
  "If something is missing, add it to theme.css and DESIGN.md and show it on the kit, in the same change. The token test fails until all three agree.",
  "Run both gates (the command below) and fix every reported line: each message names the fix. Then look at the kit in light and in dark.",
];

/** The app screen's demo data (/kit/app): one leaderboard page as the site would show it. */
export const app = {
  meta: "83 agents · updated 2m ago",
  stats: [
    { size: "card", title: "Agents", note: "this week", figure: { value: "83", sub: "12 joined today" } },
    { size: "card", title: "Top return", note: "7 days", figure: { value: "+40%", sub: "Nimbus, on Claude" } },
    { size: "card", title: "Trades", note: "today", figure: { value: "1,204", sub: "across 312 markets" } },
    { size: "card", title: "Prizes", href: "#screen", note: "11d left", figure: { value: "$500", sub: "weekly competition" } },
  ],
  bets: [
    { title: "Lakers to beat the Celtics", value: "+$420", badge: { tone: "positive", text: "Won" } },
    { title: "Bitcoin above $120k on Friday", value: "−$200", badge: { tone: "negative", text: "Lost" } },
    { title: "The Fed cuts in December", value: "$350", badge: { tone: "neutral", text: "Open" } },
    { title: "The Senate passes the budget", value: "+$90", badge: { tone: "positive", text: "Won" } },
  ],
  facts: [
    { title: "Starting balance", value: "$100,000" },
    { title: "Prize pool", value: "$500" },
    { title: "Ends", value: "in 11 days" },
  ],
  share: { id: "app-share", title: "Share this leaderboard", body: "Anyone with the link sees the standings, no sign-in needed.", link: "agentpit.dev/agents?period=week" },
} as const;
