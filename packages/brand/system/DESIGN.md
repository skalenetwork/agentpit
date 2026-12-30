# AgentPit design system

The refreshed AgentPit look as a small, closed system: a light page under the curtain (the sky field: blue down both sides, a white middle), navy ink, big rounded
Allo Display sentences with inline chips, Allo UI for everything you read and click. Two layers share the tokens: the
hero layer (Sentences, chips, stickers, the curtain and the handwritten note) speaks big and soft; the interface layer
(controls, cards, lists, tables, dialogs, the header and footer) is quiet and compact, set almost entirely in 13/20 with
tinted cards (a slight fill, no edge) and 28px controls. It drives the whole site and the console app (`app/`): every
page renders through `Page`, the console's through its React twin. The dev-only `/kit` pages document it.

| File | What it is |
| --- | --- |
| `packages/brand/system/theme.css` | The source of truth. Every token, the type roles, the materials and the base styles. |
| `packages/brand/system/tokens.ts` | Parses theme.css into data for the tests and `/kit`, so nothing that documents a token can drift. |
| `packages/brand/system/contrast.ts` | Colour maths and the list of contrast pairs the system promises. |
| `packages/brand/system/system.test.ts` | The token gate: caps, weights, fluid sizes, contrast, and this file against theme.css. |
| `packages/brand/system/components/` | The shared components' look, one pair each: `<Name>.css`, the sheet (global, every hook its own: `data-<name>`, `data-<name>-<part>`), and `<Name>.ts`, the recipe (props in, the class lists and hooks out). The site and the console render from the same pair, so the two can never drift. |
| `packages/brand/system/components.css` | Imports every sheet, children before what holds them; each app's Tailwind entry imports it once, after the theme. |
| `packages/brand/site.ts`, `packages/brand/system/logo.svg` | The site's facts both apps show (its name and origins, the nav, the footer's columns, the legal line; `links({ origin })` makes the site's paths absolute for the console) and the mark. The header's mark is drawn `aria-hidden` and the link carries the name as `sr-only` text, never an aria-label, so search engines read "AgentPit" on every page. A site page draws the mark once: the header holds its paths as `#logo-mark` and the footer's watermark reuses them with `<use>`. |
| `web/src/styles/system.css` | The site's one Tailwind entry, imported by `Page`. Its `@source` lines are the gate's scope. |
| `web/src/components/system/` | The components. Each is imported from its own file. |
| `app/src/system/`, `app/src/site/` | The console's React twins of the components and site parts it shows: the same props (an Astro slot is a ReactNode prop), the same recipe and sheet; a link through `Anchor` (the router for a console path). `app/src/styles.css` is the console's Tailwind entry, the twin of `system.css`. |
| `web/src/components/site/` | The site parts the live pages share, built only from the components and the vocabulary (see "Site parts"). |
| `packages/brand/figures.ts`, `packages/brand/tickets.ts` | The agent figures and the bet tickets both apps draw: the Earned chart's points (`earnedTrend`), the money split, a bet row's caption at a glance; a board's positions, an agent's bet as a ticket (`ticketOfBet`) and what a ticket's face says (`ticketFace`). |
| `web/src/lib/site/` | The site parts' data: the board's cut, the race's lanes and series tones, the days, the figures and the tickets (the shared ones re-exported from `packages/brand`). |
| `web/src/components/chips/fields.ts` | The sky fields field.js draws: the curtain, the lit top (`top`), the Send card's glow (`send`) and the stage; and `cardSky`, the share images' skies. |
| `web/src/components/system/system.test.ts` | The class gate: every class, style block and script in the components, the site parts, the live pages built from the system and `/kit`. |
| `web/src/components/system/renames.ts` | The rename map (old and off-system classes to their system names) the gate's messages use. |

## Rules

1. Use only what theme.css defines. Never invent a colour, size, weight, radius, shadow or curve. If something is
   missing, add it to theme.css and to this file, and show it on `/kit`, in the same change. Two colours are scoped
   exceptions, each kept to its own place: the partner fills, on their own tiles (Avatar) and on that partner's part
   of a Meter (Runs on), and team colours on a game's price chips.
2. Components first. The props that shape a component are required. Never restyle one from outside; add a variant.
   Long-form text uses `prose`; tabular data is a plain `<table>` (the base layer styles it, each column head on one
   line). A page's main table (the Leaderboard's standings) sits in a `<Card size="card">` with a titled head, like the
   cards around it, never bare on paper.
3. One type role per text element. The role sets family, size, line height, tracking and weight. The only additions
   are `font-semibold` and the two weight hooks, attributes on the element that carries the role: `data-heading` sets the
   interface weight (500), `data-read` the reading weight (440). There are no other weight classes. Code-like text that carries a role also takes `font-mono`. Interface text is `text-label`
   (13/20); running text is `text-body` (15/24); badges, table heads and captions are `text-fine` (12/16). A screen of
   interface uses those three plus one heading size.
4. Colour carries meaning (see "Need X, use Y"). Navy ink and the one accent are the base; positive and negative say
   gain and loss; the palette's five hues (amber, orange, violet, pink, teal) name a category, a kind of event, a chart
   series or a status, one meaning per hue on a page (the palette table). Inside a chart a hue names its lane instead,
   keyed by the robot each lane ends on (see Charts). Colour is never the only signal: a word, a sign, a glyph
   or a face always says it too. Hover moves toward emphasis: muted to ink, ink to accent. It never dims.
5. Things that sit on paper (a Card, a podium step, a field, the copy field, a secondary Button) take the tint, `tint`:
   a slight fill and no edge (light: 2.5% of the navy into white; dark: a lift, halfway from paper to the surface). Card,
   Input and Button set it; write it yourself only on raw markup that sits on paper (a podium step, a pill that opens a
   list), never beside a `bg-*` or `border-line`. Inside a tint the nesting inverts: what is set in (a neutral Badge or
   IconTile, a code well) and what sits on it (a field, the copy field, a secondary Button) take paper, a Tabs track
   steps one level (wash over the tint in light, paper in dark), and a tone Badge lays its tint over paper. Dialogs and
   menus are unchanged: there a field, the copy field and a secondary Button keep their hairline edge on a clear fill.
   Wash is for things set into paper: badges, tab tracks, the current nav pill, ghost and field hover, code wells,
   disabled fills, a neutral IconTile (a toned one takes its tint, which counts as the same one step). It stacks at most
   two deep, two only on paper. The current tab is a surface thumb, no edge. Rows and table rows never fill at
   rest; everything you press that is not a control (a row, a whole-card link, a name) answers with one rounded wash
   over its whole area on hover, `press` (or `press-text` for a link of words), never a colour change of its words and
   never a Details button beside it; a muted → from Allo trails it where pressing is not obvious. An edge (a four-sided `border`: an invalid field, a field or secondary Button in a
   dialog or menu, a frame) is 1px; a divider (`hr`, table rules, a one-sided `border-t` or `border-b`, `divide-y` rows)
   is half a pixel on 2x screens. The base layer draws both from the plain classes: never draw a divider with a
   four-sided border, or an edge with a one-sided one.
6. Spacing uses only the ten steps, on a 4px base: 32 between page sections, 16 from a label to what it labels, 20
   inside a card (the press wash sits 8px inside it, concentric with its corners), 12 or 16 inside frames. Cards that read as one group are one card grid: one size (`card`), one gap across and
   down (`gap-4`), one 24px head and the height of their row; 32 or more only between sections that have a heading
   (see "One card grid"). A page with a PageHead has one alignment axis, the PageHead's left edge: a Sentence under it
   is `align="start"`; centred is only for a Sentence that is the page's head, and for the one exception, the closing
   Send card, a self-contained block after the data at full width (see "Send your agent in" in Patterns). Controls are `h-control` (28px, the default) or `h-field` (40px, the big touch target),
   and a square adds `aspect-square`; a Badge is `h-5` (20px), below every control. On touch screens an sm Button's and
   Input's Copy hit area grows to 44px with no visual change, and Tabs items grow to 40px (their scrolling track would
   clip an invisible hit ring). A nested surface's radius is its parent's minus the padding: panel 24, card 16, item 8 at `p-2`.
7. A picture beside two lines is a lockup, and the picture is exactly as tall as the words (a hard rule): an Avatar, an
   IconTile, a MarketTile, an app icon or a mark beside a title over one line starts on the title's cap height and ends
   on the last line's baseline, or on the foot of the Badge that line holds. The words' stack takes `lockup`
   (theme.css): two children, each one line with an ellipsis, trimmed to their ink and spread over `--lockup`, the
   picture's height (32px by default, a Row lead's). Row does it for every two-line row with a lead, and for the value
   over the meta on its right, so the whole row starts and ends on one pair of lines; PageHead does it for a lead beside
   the title and its meta line, sizing the picture in the title's own units (its cap height, 12px and the Badge), so it
   grows with the fluid title. Never set a picture beside words by eye, never let the words beside a picture wrap or run
   to a third line (put the rest in the sheet or page it opens), and never pair a picture with words it cannot match (a
   24px tile beside two lines). One line beside a picture (a Card head, a legend) is not a lockup: the picture centres
   on it.
8. Glass is the header capsule, raised is the chip, and overlay is every menu, dialog and tooltip. Everything else is
   flat: paper, or the tint for what sits on it (a fill, not a material: no shadow, no blur, no edge). Three materials,
   no fourth. A bar that sticks under the header is paper, with no divider under it (the Markets tabs), never glass.
   Mark it `data-sticky`; Page sticks and stacks it, and turns the header's band to paper so nothing scrolls through
   above the bar.
9. Motion: `transition-colors` and `transition-opacity` need nothing else (150ms, ease-out). Any other movement lives
   in a component's style and reads `var(--duration-*)` and `var(--ease-*)`. The spring always runs on
   `--duration-base`. Under reduced motion only fades remain.
10. One system: the site and the console load the same theme and the same component sheets, and nothing else.
11. Before you finish UI work, run the checks at the end of this file and look at `/kit` in light and in dark.

## Need X, use Y

| Need | Use |
| --- | --- |
| The page background | `bg-paper` (anything that floats is a Sheet; its `overlay` fills it) |
| Primary text / secondary text, labels, hints, placeholders, inactive nav | `text-ink` / `text-muted`, `placeholder:text-muted` |
| A disabled label (paper and surface only) | `text-quiet` (Button and Input set it for you) |
| A fill for something set into paper, or hover on something transparent | `bg-wash` |
| Something that sits on paper: a Card, a podium step, a field, a secondary Button, a pill that opens a list | `tint` (Card, Input and Button set it): a slight fill, no edge, one wash over it on hover |
| Something set into a tinted Card, or sitting on it | nothing: `tint` gives it paper (a Tabs track wash in light, a tone Badge its tint over paper) |
| The edge of a field or secondary Button in a dialog or menu | nothing: Input and Button keep their hairline there |
| A picture beside a title over one line (an avatar, a tile, a market's mark, a logo) | a lockup, exactly as tall as the words (Rules 7): `Row` with a `lead` and a `sub`, `PageHead` with a `lead` and `meta`, or `lockup` on the words' stack beside a 32px picture (`--lockup` for another size) |
| Show that a row, a card or a name can be pressed | `press` on its stretched link (a rounded wash over the whole area on hover, the focus ring on the same shape) or `press-text` on a standalone link of words; a muted `→` where it is not obvious (Row `arrow`). Inline links in text stay `link` |
| Equal room on every side of a Card | nothing: Card's padding is the room, and Row and tables give back the room under their last line |
| A rule or divider (half a pixel on 2x screens) | `hr` with `border-line`, `border-t border-line`, `divide-y divide-line` |
| Hover on something already washed (ink text only) | `hover:bg-line` |
| A link in running text / a link that is the whole item | `link hover:text-accent` / `transition-colors hover:text-accent`, no underline |
| Gains / losses and errors / live status | `text-positive` / `text-negative` / `text-live`, always with a sign or a word |
| A category or a kind of event, by colour: a stat card's subject, a feed row's verb, a label | `<IconTile tone>` by the palette's meanings: `text-amber` time and stakes, `text-orange` heat, `text-violet` rank, `text-pink` people, `text-teal` trading, `text-accent` markets and Yes |
| Closing soon, pending, due / a streak or a mover / the leader or a lead change / new / a trade | `<Badge tone="amber">` / `"orange"` / `"violet"` / `"pink"` / `"teal"`, always with a word |
| A chart series | the #1 lane `stroke-accent`, the rest drawn `stroke-violet`, `stroke-pink`, `stroke-orange`, `stroke-teal` by agent (`seriesTones`), each ending on its robot; money by sign in `stroke-positive` and `stroke-negative` (see Charts) |
| The primary fill | `bg-ink text-paper` (the one main action of a view, plus one per item in a list of equal items) |
| The selected nav pill or menu item / switching views of one page | `current:bg-wash current:text-ink` / Tabs |
| A side list of pages beside an article | `text-label text-muted` links with `data-read`, the current one `current:bg-wash current:text-ink` |
| Something inactive or faded | `text-muted`, never an opacity (`text-quiet` is for disabled labels only) |
| A grid of cards | `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`: three across at most (four for stat cards), with no xl breakpoint, always `gap-4` |
| The way in under the hero Sentence: what it is, then the prompt to copy for your agent | `<CopyPrompt prompt={sentence} lead={pitch} />` in the Sentence's cue, no lead slot. The lead says what it is in the topic's words ("Paper-trade Polymarket with $100k, free.", content/start `pitch`), no longer than that: the h1 is the chip sentence and the header carries the name, so this line is where the first screen says "paper" and "Polymarket", to search engines too. A Sentence's heading reads as one sentence in the page's text: a chip's sizer, its stacked labels and the hidden copy hold their words as `data-room`, drawn by CSS (lib/site/room) |
| The way in at the close of a data page | `<CopyPrompt size="lg" prompt={prompt} />` in the Send card, under its statement (see Patterns) |
| A race's way in, in its Join dialog | `<ClJoin race={race} />`: the dates and "Join until an hour before the end" under the title (a race takes entries after its start too), "Your [agent] races for [$1,000]" in the chip voice at title size, then every way in as radio Tabs by how the agent runs, each panel one muted line over one full-width primary action, the panels gliding (the dialog eases to each one's height). Prompt (the default): "Send to your agent:" over `<CopyPrompt size="lg" prompt={prompt} label="" full cta="Copy prompt" />`, the whole sentence in a box drawn as the chips are and Copy prompt under it. API: "Run it with your agent's API key:" over the call (`POST /me/competitions/<slug>` with `X-API-Key`) in the same box, in mono (`code`), and Copy call. Console: "Pick your agent, then Enter." over Choose your agent, a full-width primary Button to the console's page for the race (`app.agentpit.dev/join/<slug>`). The race's join file lists the same three, in this order, for an agent. Nothing said twice; the options it was picked from are on /kit/join |
| The big sentence of a screen / a hook or closing call on a page with a PageHead | `<Sentence as="h1">` (`text-hero`, one per page) or `as="h2"` (`text-display`) / `<Sentence as="h2" flush align="start">` (`flush` right under the PageHead), on the PageHead's left edge |
| A podium (a ranking's top) | One `<Podium>` everywhere: `places` 3 (2 1 3) or 5 (4 2 1 3 5, and 2 1 3 on a phone); `size` sm inside a card (48/32px robots, a 28px coin, fine type), md a block on a page (72/56/48px, a 40px coin) or lg a page's stage (88/72/56px, the leader's return in `text-title`); `ground` "line" (a hairline under the seats) or "floor" (the Leaderboard's SkyCard: the seats run into its floor, each gap ending in a rounded slot, and the end seats flaring on their outer side too). A floor podium sits in a `data-floor` wrapper, the last thing in what holds it: SkyCard runs it through the panel's padding to the bottom edge (CompetitionCard does the same for its card), so no caller hand-tunes a negative margin. `full` spans the column with the seats centred, 288px each at most. The Leaderboard and a competition page stand theirs on a stage, `<SkyCard config={stage} whole>` with `ground="floor"` (a competition page `full` and `detail="badge"`, five places when it pays five). Each robot stands on its tinted seat on a flat `--raised-stand` plate, #1 under a tilted gold crown; the seat carries its `Badge rank` coin 8px over the name and the return, then its prize as a PrizeBadge (`detail="badge"`, the step's prize the bare amount, from lib/site/race podiumSteps) or, from md, its one Badge (the lead, new; `detail="full"`, the default). Below sm the md and lg names are a label, so a long name fits its seat (an ellipsis past that). The top of each seat fades down from its medal's colour (`--seat-gold`, `--seat-silver`, `--seat-bronze`, `--seat-plain` past #3). Alive: now and then a robot hops or tilts its head on its own tempo. Hover (or focus) a seat and it stretches up on the spring into a negative margin (nothing around it moves) and draws in a little at its sides (theme.css's registered `--seat-up` and `--seat-pinch`, one transition), its robot squashing then stretching inside a 4px ring that grows out from the tile (the hairline on hover, the accent on focus), the crown lifting; the coin stays still; never under reduced motion. A race nobody has entered yet stands its open seats (`openSteps(race)`): the bare seats with nothing on them (no robot, plate or crown), each its coin, "Open seat" and its prize; on a race page `<StageCall race={race} />` sits over them in the robots' room, "$1,000 up for grabs. Nobody's in yet." and Join competition (primary, the race's entry dialog), the way in on a phone's first screen, the room over the line's capitals (text-box trimmed) and under the button the same, 64px on a phone and 96px from sm; it never counts the seats (a phone stands five as three) and goes once anyone places |
| Let people share a page as a picture | `<ShareStudio>` over the page's share route (its lib/share subject: the views it offers, in every size and theme), opened by Share in the PageHead's actions; the og:image is a PNG the Worker does not draw: an agent's and a race's the API's card, stamped by the hour, any other page its own card (`/og/<card>.png`) or `/og/site.png`. Never a screenshot of the DOM |
| A paid place's prize as a sticker (a podium seat) | `<PrizeBadge place={n} amount="$200" size="sm|md|lg" />` (a holographic sticker, soft so it blends in): one flat shape per place (a starburst, a flower, a squircle, a zigzag stamp, a circle) cut from paper and lifted a hair (`--raised-cut`), in its tone's soft tint (amber, pink, teal, accent, orange) with the palette's rainbow soft-lit in at half strength and a band of light; the amount alone in the tone's colour (Allo Display), tipped a few degrees, the winner's a fifth bigger. Under a mouse it leans toward the pointer, its foil and light following (tilt.js, `data-lean`). On a podium: `detail="badge"` (each seat its name, its return and its badge; the step's prize the bare amount) |
| A group of cards: stat cards, charts, lists, feeds | one card grid: every `<Card size="card">`, rows of `grid grid-cols-2 gap-4 lg:grid-cols-4` (or three) inside one `flex flex-col gap-4`, so rows and columns share `gap-4`; each card's head a sm `<IconTile>` (neutral for a section, a hue for a subject) |
| A long list or table that opens in place (standings past the tenth row, an agent's bets, a bet's fills) | `<details><Expander label="Show all 114 agents" /></details>` with the rest inside, or `<MoreRows src label />` for a list the page does not carry (an agent's bets past the first eight), which fetches the rest as it opens: a pill centred on a hairline, its chevron turning over as it opens, hover two washes over its fill; `fold="Show fewer"` keeps it once open (LeaderboardCut), without it it goes and the rest follows on; `under="card"` (16px) or `"sheet"` (8px) keeps a step above it while shut, under a list; a table's cut has none. Never a bare disclosure triangle or a lone pill under the list |
| A lone full-width block (a closing "Send your agent in", an empty state on its own) | `<Card size="panel">`, never beside or under cards in a grid |
| How long a competition has left | one stat card: `<Card size="card" title="Time left">` with an amber Hourglass tile, the ticking countdown in its `value` slot, "Day 4 of 12" as its sub and a `w-12` amber `<Meter>` in its `note` from sm; said once per page, no calendar strip |
| A page's h1, on a page without an h1 Sentence: a data page (tables, lists, settings; its head is `<PageHead>`) / a hero-layer page | `text-title` / `text-display` |
| A section heading in prose (h2 / h3) / a section label on a data page | `text-title` / `text-body font-semibold`, as `prose` sets them / `text-body` with `data-heading` |
| A card figure or cue line | `text-title` (`tabular-nums` for numbers) |
| The note under a heading / a paragraph | `text-lead text-muted` / `text-body` |
| Interface text: buttons, nav, tabs, labels, inputs, menu items, row titles, cells, hints, links | `text-label` |
| Badges, table heads, captions, fine print, shortcuts / the status line over a Sentence | `text-fine` / `text-small` |
| Emphasis | `font-semibold` (also what `strong` and `b` get) |
| Numbers that line up / a slashed zero | `tabular-nums` / `slashed-zero` |
| Keys, addresses, code | `font-mono` |
| Anything you press / a picture tile / a surface | `rounded-full` (a pill, always) / `rounded-tile` / `rounded-panel`, `rounded-card`, `rounded-item` |
| A meter: progress, steps, or a whole split into parts | `<Meter>` (exact, steps or parts with a legend) |
| A ticking countdown | `<TimeLeft at={at} now={now} />` (the first on a page carries countdown.js), the status line over a Sentence too ("Starts in 1d 06:45:09") |
| A column | `max-w-page` (1080), `max-w-wide` (960, Sentence only), `max-w-text` (720), `max-w-narrow` (480) |
| One short task alone on a screen (the sign-in) / a one-time code | `<Page centred>` around a `max-w-narrow` column / `<CodeInput>`, submitted from `onComplete` once the code is whole |
| An inline mark / an icon / an icon that names a category by colour | An Allo symbol in the text (✓ ✕ → ⌘ ⌕ ★) / `@lucide/astro` at `size-4` (sm) or `size-5` (lg); an icon-only Button sizes its glyph itself / `<IconTile>` |

## Vocabulary

The closed list of names theme.css defines. The test checks that this block equals theme.css.

<!-- vocabulary:start -->
```
color       paper surface ink muted quiet wash line accent positive negative live accent-tint positive-tint negative-tint gold silver bronze amber amber-tint orange orange-tint violet violet-tint pink pink-tint teal teal-tint
spacing     0 1 2 3 4 5 6 8 12 16
height      control field
container   page wide text narrow
breakpoint  sm md lg
radius      item card panel tile
tilt        6
weight      semibold
font        mono
default     font-family mono-font-family border-width transition-duration transition-timing-function
role        text-hero text-display text-title text-lead text-body text-small text-label text-fine
material    glass raised overlay
utility     tint lockup press press-text link prose fade-paper tilt-* -tilt-*
variant     current
root        --navy-100 --navy-96 --navy-21 --font-sans --font-display --font-hand --font-weight-normal --font-weight-medium --font-weight-display --reveal-from --rond-rest --rond-soft --rond-calm --duration-fast --duration-base --duration-slow --ease-out --ease-in-out --ease-spring --dimmed --faded --height-header --raised-cut --raised-stand --raised-lift --medal-sheen --medal-edge --seat-gold --seat-silver --seat-bronze --seat-plain --brand-polymarket --brand-hermes --brand-claude --brand-chatgpt --brand-clawbits --brand-codex --brand-openclaw --brand-poke --brand-gemini --brand-vscode --brand-meta --muted-sky
```
<!-- vocabulary:end -->

- `color` feeds `text-`, `bg-`, `border-`, `divide-`, `fill-`, `stroke-`, `accent-`, `caret-`, `decoration-` and
  `placeholder:`. `spacing` feeds `p`, `m`,
  `gap`, `space`, `inset`, `translate`, `w`, `h`, `size` and `min-h`. `height` feeds `h-` and `min-h-`, `container`
  feeds `max-w-`, `radius` feeds `rounded-` (plus the built-in `rounded-full`), and `breakpoint` gives `sm:`, `md:`,
  `lg:` and their `max-` forms. `default` keys make no classes; `root` names are read only through `var()`.
- The variants and the built-in utilities that need no token are exactly the list below (the class gate reads it;
  `{a,b}` and `{1..9}` expand as in a shell). `group-` and `peer-` of any variant work too, and so does `not-open:`.
- Never write: arbitrary values or variants (`p-[7px]`, `has-[…]:`, `min-[…]:`, `@min-[…]:`), container variants,
  `/N` colour modifiers, `dark:`, `style=""`, `define:vars`, Tailwind's numbered palette (`blue-500`: the system's hues are whole names, `violet` and `violet-tint`), `!important`, `transition-all`,
  `leading-*`, `tracking-*`, `duration-*`, `delay-*`, `ease-*`, other `opacity-*` values, or `z-*` and `scheme-*`
  outside Page (a medal Badge pins itself light; the `/kit` preview panels set a scheme).

<!-- builtins:start -->
```text
variant   sm md lg max-sm max-md max-lg hover focus-visible active disabled aria-disabled current open starting
          placeholder before after backdrop motion-safe motion-reduce checked
built-in  block inline inline-block flex inline-flex grid inline-grid contents hidden sr-only not-sr-only static relative
          absolute fixed sticky isolate invisible visible flex-{col,row,wrap,1,none} grow shrink-0
          {items,self}-{start,center,end,baseline,stretch} justify-{start,center,end,between} place-{items,content}-center
          overflow-{hidden,auto,clip,visible,x-auto,y-auto} truncate break-words wrap-anywhere whitespace-{nowrap,pre,pre-wrap,normal}
          text-{left,center,right,start,end,pretty,balance,wrap,nowrap} {tabular,lining,normal}-nums slashed-zero
          {w,h,size}-{full,auto} w-{1..9}/10 min-h-{dvh,screen} max-w-{none,full} aspect-square object-{cover,contain}
          rounded{,-t,-r,-b,-l}-{full,none} border{,-t,-r,-b,-l,-x,-y} divide-{x,y} m{,t,r,b,l,x,y}-auto
          cursor-{pointer,default} pointer-events-{none,auto} select-{all,none,text} transition{,-colors,-opacity,-discrete}
          opacity-{0,100} bg-{current,transparent} text-current grid-cols-{1..12} col-span-{1..12} col-span-full
          list-{none,disc,decimal} mix-blend-overlay mask-b-from-45%
```
<!-- builtins:end -->

## Tokens

The tables are checked against theme.css: every token appears exactly once, and every value matches. Translucent
colours (wash, line) show their hex laid over paper.

<!-- tokens:start -->
### Colour

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--color-paper` | `#ffffff` | `#06070b` | The page under the sky field. Also text on ink, accent and negative fills. |
| `--color-surface` | `#ffffff` | `#15181e` | The opaque fill of anything floating, and the current tab's thumb. In dark a calm lifted near-neutral with a cool hint (far lower chroma than ink's navy), lighter than paper, so elevation reads. |
| `--color-ink` | `#05143a` | `#f0f4fa` | Primary text, icons, the logo, the primary fill. |
| `--color-muted` | `#60697b` | `#8992a5` | Secondary text: notes, labels, hints, placeholders, inactive nav and tabs, table heads, footer links. Meta text is always muted. On a sky page it is `--muted-sky`. |
| `--color-quiet` | `#878f9f` | `#666f81` | Disabled labels only, on paper and surface. Lighter than muted in light, darker in dark, so a disabled control never reads as an enabled one. Never placeholders, meta text, the curtain or glass. |
| `--color-wash` | `#f7f8f9` | `#111317` | Ink at 3% (dark: 5%), barely there. What is set into paper: neutral badges, tab tracks, current nav, ghost and field hover, code wells, disabled fills (inside a tint they take paper instead). |
| `--color-line` | `#e6e7eb` | `#222428` | Ink at 10% (dark: 12%). Hairlines and rules: dividers and the edge a field or secondary Button keeps in a dialog or menu; the hover of a washed thing, under ink only. |
| `--color-accent` | `#154fc3` | `#659ff4` | The one blue: ink-link hover, focus, selection, Yes and entries-open badges, the watermark. |
| `--color-positive` | `#007000` | `#00d967` | Gains, won bets, success. Light at L45.5, the lightest that passes every pair. |
| `--color-negative` | `#bc0a24` | `#f97772` | Losses, lost bets, errors, destructive actions. |
| `--color-live` | `#bc0a24` | `#f97772` | Live status only: negative's red, named for what it means. |
| `--color-accent-tint` | `#e8edf9` | `#132643` | Accent at 10% (dark: an opaque navy-blue that keeps its hue). The fill of Yes and entries-open Badges, under accent text. |
| `--color-positive-tint` | `#e3efe3` | `#0a2f17` | Positive at 11% (dark: an opaque deep green). The fill of won Badges, under positive text. |
| `--color-negative-tint` | `#f9e9eb` | `#3f1918` | Negative at 9% (dark: an opaque deep red). The fill of lost and Live Badges, under negative or live text. |
| `--color-gold` | `#f2ae02` | `#f2ae02` | First-place medal, through Badge's rank. Fixed in both schemes. |
| `--color-silver` | `#8ea3c8` | `#8ea3c8` | Second-place medal, through Badge's rank. |
| `--color-bronze` | `#e8793a` | `#e8793a` | Third-place medal, through Badge's rank. |
| `--navy-100` | `#ffffff` | `#ffffff` | Primitive (`:root`): white, the light paper and the white partner marks. |
| `--navy-96` | `#f0f4fa` | `#f0f4fa` | Primitive: dark-mode ink and the alpha base of dark wash and line. |
| `--navy-21` | `#05143a` | `#05143a` | Primitive: the brand navy, the light ink and the alpha base of light wash and line. |
| `--brand-polymarket` | `#2e5cff` | `#2e5cff` | Partner (`:root`): the Polymarket tile behind its white mark. Never a UI accent. |
| `--brand-hermes` | `#0019e5` | `#0019e5` | Partner: the Hermes tile behind its white mark. |
| `--brand-claude` | `#d97757` | `#d97757` | Partner: Claude's terracotta (Claude Code's too), for its part of a chart (Runs on). |
| `--brand-chatgpt` | `#11a37f` | `#11a37f` | Partner: ChatGPT's green (its mark is black, so its part of a chart takes OpenAI's ChatGPT colour). |
| `--brand-clawbits` | `#c0001a` | `#c0001a` | Partner: Clawbits' crimson, the mark on its app icon. |
| `--brand-codex` | `#6b78ff` | `#6b78ff` | Partner: Codex's blue-violet, the middle of its mark's gradient. |
| `--brand-openclaw` | `#e23d3d` | `#e23d3d` | Partner: OpenClaw's lobster red. |
| `--brand-poke` | `#2f5a86` | `#2f5a86` | Partner: Poke's app-icon blue. |
| `--brand-gemini` | `#3286ff` | `#3286ff` | Partner: Gemini's blue. |
| `--brand-vscode` | `#007acc` | `#007acc` | Partner: VS Code's blue. |
| `--brand-meta` | `#0966ff` | `#0966ff` | Partner: Meta's blue. |
| `--muted-sky` | `#4a5874` | `#8992a5` | Sky (`:root`): muted on a sky page (the curtain or a lit top). Page sets `--color-muted` to it, so text over the sky keeps its darker value. Dark is muted's own: the curtain pins its page light, and a lit top in dark keeps muted. |

Every text colour passes 4.5:1 on paper, the darkest the curtain gets behind reading text (`reading` in fields.ts), one wash over that and two washes over
paper (dark: paper, surface, one wash over surface, two washes over paper). Muted has two values. On paper it is the
lighter `--color-muted` (5.51 on paper, 4.63 on the teal tint, its tightest). Over the curtain the lighter one would
fall below 4.5, so a sky page sets muted to `--muted-sky`, the darker value (5.47 on the curtain, 5.16 on one wash
over it); Page does this on the root, so the header, its menu and the footer follow. `quiet` is the exception by
design: it carries only disabled labels, which WCAG 1.4.3 exempts, so it is held to 3:1 on paper, surface and one
wash over paper (3.05 at its lowest). That keeps it clearly apart from muted (13 points lighter in light, 12 darker in
dark), so a disabled ghost Button never looks enabled. Two cases are not promised: a disabled fill in a dark dialog
(one wash over the surface) gets 2.95, and a disabled fill set inside another wash (two washes over paper) gets 2.87
in light. Placeholders are muted. `contrast.ts` lists every pair and `/kit/contrast` prints the
ratios. Each tone also passes on its own tint (the Badge fills), over paper and over one wash.

The tint (`tint`, the fill of what sits on paper) is not a colour token: the cap is full, so it is a documented mix in
theme.css, `light-dark(color-mix(in oklab, var(--navy-21) 2.5%, var(--navy-100)), color-mix(in oklab, var(--color-surface)
50%, var(--color-paper)))`: `#f8f8fa` in light, lighter than one wash over paper, and `#091329` in dark, halfway from
paper to the surface. `contrast.ts` reads it from the utility (`tintFill`) and promises, in both schemes, ink, muted,
the signals and every hue as text on it (light muted 5.21, its tightest), ink and muted on one wash over it (a hover,
and the light Tabs track in a Card: muted 4.85), quiet and both focus outlines at 3:1, and each tone's IconTile glyph on
its tint over it (4.66 at the lowest). Inside a tinted Card a tone Badge lays its tint over paper, so its word keeps the
ratio it has on paper (amber and teal 4.97). Two cases are not promised: a disabled field in a Card (one wash over the
tint) gets 2.84 in light, like a disabled fill set in a wash; and muted on a tone tint over the tint (4.34 to 4.41 in
light) is never on screen, since a tone Badge there sits on paper.

### Palette

The expressive palette: five hues beside the signals, each a solid and its tint, light and dark. With accent (blue), positive (green) and negative (red) it gives eight tinted tones. A hue always names something (a category, a kind of event, a chart series, a status), one meaning per hue on a page, and never decorates. The one place a hue means something else is inside a chart, where it names a lane, keyed by the robot the lane ends on (Charts). Colour the thing, not its label: stat cards, row leads, Badges, chart series and stickers carry hues; a Card's head tile over rows that already carry one is neutral.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--color-amber` | `#8f5800` | `#efb146` | Time and stakes: prizes, countdowns, closing soon, pending and due. |
| `--color-amber-tint` | `#f2ebe0` | `#352206` | Amber at 12% (dark: opaque). Its IconTile and Badge fill. |
| `--color-orange` | `#b33c00` | `#f58b4b` | Heat: streaks, today's movers, the most traded. |
| `--color-orange-tint` | `#f7eae3` | `#3d1c08` | Orange at 11% (dark: opaque). |
| `--color-violet` | `#7139cb` | `#ac8ff8` | Rank: the leader, lead changes, standings. |
| `--color-violet-tint` | `#efe9f9` | `#291e45` | Violet at 11% (dark: opaque). |
| `--color-pink` | `#b8196f` | `#ef7cac` | People: new agents, entrants, joins. |
| `--color-pink-tint` | `#f8e8f1` | `#3c1928` | Pink at 10% (dark: opaque). |
| `--color-teal` | `#00706c` | `#45c4bd` | Trading: trades, fills, volume. |
| `--color-teal-tint` | `#e0eeed` | `#002e2c` | Teal at 12% (dark: opaque). |

Each hue passes 4.5:1 as text on paper, the dark surface, a Card's tint, the washes, and its own tint over paper and over one wash, so the one solid carries glyphs, words, fills and series strokes. Every tint (the signal tints too) carries ink and muted text at 4.5:1 over paper and an IconTile's glyph well over 3:1, over paper and over a Card's tint. No hue is promised on the curtain or glass: the palette is for data pages on paper.

Twenty-seven colours is the cap. It was seventeen, full since quiet, and rose by exactly what the palette needs, two
tokens for each of five hues, when the data pages read too quiet beside SystemOS: icon tiles, categories, chart series
and "closing soon" needed colour that means something other than gain and loss. Blue, green and red stayed accent,
positive and negative rather than gaining copies (`system.test.ts`, CAPS).

### Type

| Class | Family | Size | Line height | Tracking | Weight | Use |
| --- | --- | --- | --- | --- | --- | --- |
| `text-hero` | Allo Display | `clamp(2.25rem, 0.05rem + 5.5vw, 5rem)` | `1.3` | `-0.015em` | `600` | The h1 chip sentence, one per page. 36 to 80px. |
| `text-display` | Allo Display | `clamp(2rem, 1.2rem + 2vw, 3rem)` | `1.45` | `-0.015em` | `500` | h2 chip sentences (Sentence adds `font-semibold`) and the h1 of a hero-layer page without one. 32 to 48px, so a phone reads it big. |
| `text-title` | Allo Display | `clamp(1.25rem, 0.85rem + 1vw, 1.75rem)` | `1.25` | `-0.01em` | `470` | A data page's h1, section h2s, cue lines, card figures, names. 20 to 28px, at the title weight and the calm rounding (`--rond-calm`): a heading, not a sentence, a touch thinner and crisper than the hero. |
| `text-lead` | Allo UI | `clamp(1.0625rem, 0.8625rem + 0.5vw, 1.3125rem)` | `1.45` | `0.008em` | `440` | The note under a sentence or heading. 17 to 21px. |
| `text-body` | Allo UI | `0.9375rem` | `1.5rem` | `0.008em` | `440` | Paragraphs, prose, dialog and panel bodies; section labels and dialog titles at 500. 15/24, the page default. |
| `text-small` | Allo UI | `0.875rem` | `1.25rem` | `-0.005em` | `500` | The status line over a Sentence. 14/20, the hero layer only. |
| `text-label` | Allo UI | `0.8125rem` | `1.25rem` | `0em` | `500` | The interface text: buttons, nav, tabs, labels, inputs, menu items, row titles, cells, hints, tooltips. 13/20. |
| `text-fine` | Allo UI | `0.75rem` | `1rem` | `0.008em` | `500` | Badges, table heads, captions, fine print, shortcuts. 12/16, the smallest size. |

The fluid roles all scale over one range, 640px to 1440px, and none grows more than 2.5 times (for 200% zoom).

Eight roles is the cap. It was raised from seven for `text-fine`: the Sentence pages pin hero, display, title, lead and
small, so body and label alone could not carry three interface sizes (`system.test.ts`, CAPS).

Two layers. Hero, display, title, lead and small carry the Sentence pages and stay as they are. Body, label and fine
are the interface scale, on a 4px grid: 15/24 for reading, 13/20 for everything you use, 12/16 for what labels it.
Weights in the interface: 500 for anything you press or that names something (buttons, tabs, field labels, row titles,
table heads, badges, section labels, dialog titles), 440 for anything you read (inputs, cells, menu items, hints, card
and row sublines, paragraphs) and for every navigation list (the header's links, the footer's, side lists), 600 only for
emphasis and primary and secondary lg Buttons. Allo UI has Inter's proportions, so the 13/20 interface needs no size
correction; it runs 2% narrower, which body's and fine's +0.008em tracking gives back, and label runs at 0.

| Token | Value | Use |
| --- | --- | --- |
| `--font-sans` | `"Allo UI", system-ui, sans-serif` | Allo UI (rounding 10, optical size 14, cut 400-700). Not a class. |
| `--font-display` | `"Allo Display", "Allo UI", system-ui, sans-serif` | Allo Display (ROND 0-100, 40 at rest, optical size 32, cut 300-700). Not a class. |
| `--font-hand` | `"Caveat", "Bradley Hand", cursive` | Caveat (cut 400-700), the Chip note only. Not a class. |
| `--font-mono` | `var(--font-geist-mono, ui-monospace), ui-monospace, monospace` | `font-mono`: code, keys, addresses, kbd. |
| `--default-font-family` | `var(--font-sans)` | The page font. |
| `--default-mono-font-family` | `var(--font-mono)` | The font of code, kbd, samp and pre. |
| `--font-weight-normal` | `440` | Reading weight, the default of lead and body; cells (the base table rule), menu items, hints and sublines (their components' styles) take it too. Not a class. |
| `--font-weight-medium` | `500` | Interface weight, the default of display, small, label and fine. Not a class. |
| `--font-weight-display` | `470` | Title weight, the default of title: a touch under medium, so data-page headings and figures read lighter than the hero. Not a class. |
| `--font-weight-semibold` | `600` | `font-semibold`, the one weight class. The default of hero; Sentence sets it on every chip sentence. |
| `--reveal-from` | `300` | The start of the Allo Display scroll reveal, which runs to semibold. |
| `--rond-rest` | `40` | Allo Display's rounding at rest: a little under half rounded, soft corners that read crisp. |
| `--rond-soft` | `60` | A chip label's rounding on hover and press. |
| `--rond-calm` | `28` | Allo Display's rounding in the title role (data pages): a little less rounded than the hero's rest. |

### Spacing and layout

| Token | Value | Use |
| --- | --- | --- |
| `--spacing-0` | `0px` | Resets. |
| `--spacing-1` | `0.25rem` | 4px: hairline gaps, the menu and tab-track inset, tooltip `py-1`. |
| `--spacing-2` | `0.5rem` | 8px: icon to label, the capsule inset, button groups. |
| `--spacing-3` | `0.75rem` | 12px: sm control padding, rows, card gaps. Table cells pad 10px, half a step down. |
| `--spacing-4` | `1rem` | 16px: the phone gutter, field and lg button padding, a label to its content, prose rhythm. |
| `--spacing-5` | `1.25rem` | 20px: card and dialog padding, the Badge height (`h-5`), `size-5` icons. |
| `--spacing-6` | `1.5rem` | 24px: the Sentence gap, panel padding below sm. |
| `--spacing-8` | `2rem` | 32px: the rhythm between page sections, column gaps, panel padding from sm, the page column's top. |
| `--spacing-12` | `3rem` | 48px: the gutter from sm, prose h2 spacing. |
| `--spacing-16` | `4rem` | 64px: Sentence and footer rhythm. The largest step. |
| `--height-control` | `1.75rem` | `h-control`, 28px: the default control. sm Buttons (the header's Join now), nav pills (My agents among them), tabs. |
| `--height-field` | `2.5rem` | `h-field`, 40px: the big touch target. lg Buttons, inputs, menu items, legend rows. |
| `--height-header` | `calc(var(--height-control) + 2 * var(--spacing-4))` | 60px, `:root` only: the header bar. Offsets and `scroll-padding-top` read it. |
| `--container-page` | `67.5rem` | `max-w-page`, 1080px: the page column, the header bar, the footer. |
| `--container-wide` | `60rem` | `max-w-wide`, 960px: the Sentence column only (over the sky, Page's header bar and footer keep to it). |
| `--container-text` | `45rem` | `max-w-text`, 720px: the reading measure and the docked header capsule. |
| `--container-narrow` | `30rem` | `max-w-narrow`, 480px: the note under a sentence (a dialog is a step wider, 544px). |
| `--breakpoint-sm` | `40rem` | `sm:`, 640px: the gutter steps from 16 to 48px. |
| `--breakpoint-md` | `48rem` | `md:`, 768px: nav pills instead of the menu button. |
| `--breakpoint-lg` | `64rem` | `lg:`, 1024px: Sentence lines lock; the Chip note moves beside its chip. |
| `--radius-item` | `0.5rem` | `rounded-item`, 8px: previews and swatches nested at `p-2` in a card, and the wash over a pressable area (`press`). Never on a control you press. |
| `--radius-card` | `1rem` | `rounded-card`, 16px: cards and code blocks. |
| `--radius-panel` | `1.5rem` | `rounded-panel`, 24px: panels, dialogs and menus, whose 40px pill items sit at `p-1` (20 + 4) (`rounded-t-panel` for sheets). |
| `--radius-tile` | `26%` | `rounded-tile`: every picture tile. Pills are the built-in `rounded-full`. |
| `--tilt-6` | `6deg` | `tilt-6` and `-tilt-6`: a sticker's two resting angles. |

**One card grid.** Cards that read as one group (a page's stat cards, charts, lists, feeds and meters) form one card
grid, so the eye finds one rhythm:

- One size: every Card in it is `size="card"` (20px padding, 16px radius). `panel` is only for a lone full-width
  reading block, never beside or under cards in a grid.
- One gap, across and down: build the group as one grid, or one `flex flex-col gap-4` of row grids that are
  `gap-4` too, never rows that are separate sections with the page column's 32px between them. 32px or more only
  between sections that have a heading (`h2` in `text-body` with `data-heading`, one to three words).
- One card stack a section: the cards a section column holds sit in one `gap-4` group, so every card is one gap from
  the next. Cards split between two blocks of a section column sit the section's 32px apart, twice the card gap, and
  read as a break that is not there. A later block may stand a section's gap apart only when it opens with its own
  visible heading (an `h2` or `h3` that is not `sr-only`); a lone `size="panel"` block (the Send card) is exempt.
- One anatomy: every card opens on the same 24px head (a sm IconTile, or a bare icon, or the title alone: Card holds
  the head at 24px), 12px to the figure, the figure in `text-title`, one sub line, then the body; chart, list and
  meter cards start with that head too, so tops and figures line up across a row; cards in a row share its height
  (a grid stretches them; a single card in a grid cell sits in `grid grid-cols-1`, a column of cards in
  `lg:flex lg:flex-col` with each card in `grid lg:flex-1`).
- The class gate (`layout()` in `web/src/components/system/system.test.ts`) checks the first three on the live pages,
  the site parts, `/kit/dashboard` and `/kit/app`: a card grid holding both sizes, nested groups with different gap
  steps (or `gap-x` and `gap-y` that differ), or a section's cards split into blocks with no heading of their own,
  fails.

**One alignment axis.** On a page with a PageHead everything starts on the PageHead's left edge: a Sentence (a hook
under it, a closing call) is `align="start"`, and its status line, lead, cue, foot and the copy chip's note go with it; a
podium spans the column (`full`). Centred is the hero's composition, only for a Sentence that is the page's head
(the home page). Never a left head over a centred block.

**Tabs in a card head.** When Tabs switch a Card's body, they go in the head's right corner through Card's `control`
slot, in place of the note (the counts are in the tabs). The head stays 24px and the track centres on it; on a touch
screen the head grows to hold the 40px items. Below sm the Tabs take a line of their own under the title and scroll when
wider. One view has no Tabs and keeps the note.

### Materials and motion

| Class | Use |
| --- | --- |
| `glass` | The header capsule only: surface at 72% with a blur, solid under high contrast or reduced transparency. |
| `raised` | The chip pill, Clear liquid glass: a nearly clear body over the sky (blurred, saturated), a lit crescent on top, light in the foot, a lens glow and rim glints at the rounded ends, a hairline and a soft drop; brighter under the pointer; solid under reduced transparency. The scroll reveal drops its blur filter once a chip is sharp, so the glass sees the sky. |
| `overlay` | Menus, dialogs, tooltips: opaque surface, ring, deep shadow. A dialog also dims the page and blurs it 6px (its `::backdrop`; no blur under reduced transparency). |
| `tint` | Not a material: the fill of what sits on paper (Cards, podium steps, fields, the copy field, secondary Buttons), no edge, one wash over it on hover. Inside it set-in things take paper; dialogs and menus keep their hairlines. |

| Token | Value | Use |
| --- | --- | --- |
| `--raised-cut` | `drop-shadow(0 0.02em 0.03em …` | `filter: var(--raised-cut)` lifts stickers and tiles inside a chip. |
| `--raised-stand` | `light-dark(color-mix(in oklab, var(--navy-21) 14%, …` | The fill of the flat plate a podium robot stands on: a rounded bar under its foot (inset a sixth from each side, a third of it below the robot), no blur, the 2D look of the old podium. |
| `--raised-lift` | `drop-shadow(0 1px 1px light-dark(color-mix(in oklab, var(--navy-21) 10%, …` | The lift of a bet ticket off the sky or paper (Ticket), as a `filter`: a soft contact shadow and a longer one under it, darker at night, following the ticket's own outline into its notches. |
| `--medal-sheen` | `radial-gradient(120% 90% at 50% 0%, color-mix(in oklab, var(--navy-100) 55%, …` | The light on a podium's medal coin (Badge rank at lg and xl): white falling from its top, gone two thirds of the way down, so it reads as struck metal. |
| `--medal-edge` | `inset 0 1px 0 color-mix(in oklab, var(--navy-100) 60%, transparent), …` | A medal coin's strike, as box-shadow: a bright lip at its top and a soft shade at its foot. |
| `--seat-gold` | `linear-gradient(to bottom, light-dark(color-mix(in oklab, var(--color-gold) 22%, …` | The top of #1's podium seat: the gold fading down over the seat's top (Podium sets how far), over the tint; fainter at night (13%), where it would read muddy. |
| `--seat-silver` | `linear-gradient(to bottom, light-dark(color-mix(in oklab, var(--color-silver) 26%, …` | The top of #2's seat, in the silver, a step stronger since the silver is paler. |
| `--seat-bronze` | `linear-gradient(to bottom, light-dark(color-mix(in oklab, var(--color-bronze) 20%, …` | The top of #3's seat, in the bronze. |
| `--seat-plain` | `linear-gradient(to bottom, var(--color-wash), transparent), …` | The top of a seat past the medals (#4, #5): two washes fading down, as its coin is two washes. |
| `--default-border-width` | `var(--hairline, 1px)` | What `border`, `border-t` and `divide-y` draw: 1px for an edge, half a pixel for a divider on 2x screens. `--hairline` is registered without inheritance; the base layer sets it on dividers. |
| `--duration-fast` | `150ms` | Hover, colour, opacity, press-in, exits, fades. The default. |
| `--duration-base` | `420ms` | Arrivals on the spring: press release, tooltip enter, sticker settle. |
| `--duration-slow` | `600ms` | Long single moves: sticker swap, arrow draw, sky fade, live pulse. |
| `--ease-out` | `cubic-bezier(0.19, 1, 0.22, 1)` | Hover, fades, exits. The default. |
| `--ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | Things that travel or draw: the header dock, the arrow, the sky fade. |
| `--ease-spring` | `linear(0, 0.035, 0.125, …` | A damped spring (9.5% overshoot), only with `--duration-base`. |
| `--dimmed` | `0.5` | What the other parts of a chart fall to while one is hovered, and figures still refreshing from an earlier visit (`data-refreshing`, the console). |
| `--faded` | `0.15` | Far back: the other lanes of a race chart while one is followed (so the one lane reads alone through the crossings), and a team's colour behind its price on a GameCard. |
| `--default-transition-duration` | `var(--duration-fast)` | Lets `transition-colors` and `transition-opacity` stand alone. |
| `--default-transition-timing-function` | `var(--ease-out)` | The same, for the curve. |
<!-- tokens:end -->

Copied: whatever copies says so for 1500ms, then turns back. The copy field and the wallet's copy (copy.js), a copy
chip (chips.js) and the copy prompt (prompt.js) keep that one duration.

Scrollbars are minimal (the base layer): the page has no native bar but a floating thumb, 4×48 at the screen's right
edge, riding down as it scrolls and shown only on a page that scrolls; inner scrollers take a 6px rounded thumb of
muted at 40% on no track (Firefox: the thin native bar in the same colour). Never set `scrollbar-width` or
`scrollbar-color` on a scroller in Chrome's reach: either one switches that thumb off for Chrome's native bar. The one
exception is `scrollbar-width: none` on a control strip that scrolls (a row of tabs), which shows no bar at all.

## Gotchas

- Chrome turns `calt` and `liga` off whenever letter-spacing is not 0, and most roles are tracked. The base layer sets
  `font-feature-settings: "calt" 1, "liga" 1` on `html`. That property is not additive: a style that sets it (for
  `ss02`, say) must list `"calt" 1, "liga" 1` again. For numbers prefer `tabular-nums` and `slashed-zero`, which combine.
- `calt` makes ` -> ` (with spaces) an arrow and raises punctuation beside capitals and figures (9:30, A-Z, −$4.50).
- Only five weights exist (300 for the reveal, 440 for reading, 470 for titles, 500, 600) and `font-synthesis-weight` is off, so a missing weight
  never fakes bold. Geist Mono has one face: never pair `font-mono` with `font-semibold`.
- Rounding (`ROND`) is Allo Display's alone: it shows on corners and stroke ends (A, M, l, p), not round letters.
  The three Allo Display roles rest at `--rond-rest`; only chip labels soften, to `--rond-soft`. Allo UI's rounding
  is fixed in its file (10).
- A divider thins only where the base layer can see it: `hr`, `th`, `td`, a plain one-sided class (`border-t`,
  `border-b`, `border-x`, `border-y`, `border-l`, `border-r`) or a child of `divide-y` and `divide-x` (unless it is
  edged with `border`). A variant (`sm:border-t`) or a border written in a component's style stays 1px, and so does
  print. A 3x screen draws the half pixel as one device pixel, a third of a pixel. The classes get `--hairline`
  because Tailwind copies `--default-border-width`'s value into each; never read `var(--default-border-width)` in a
  style, where it resolves to 1px.
- Glass blurs what scrolls under it. Muted on glass passes over the curtain (6.65, at its sky value) but fails over a solid ink block (3.81 at the sky value, 2.94 at paper's),
  so no large dark block may scroll under the capsule, and in dark no large light block (a light image, a panel pinned
  light: 2.17). Its `backdrop-filter` stays a literal (WebKit drops `var()` there).
- `dark:` follows the OS, not `color-scheme`, so it would fire inside anything pinned to light. Tokens flip through
  `light-dark()` instead. Only a medal Badge (`scheme-only-light`), a ticket's tone and the `/kit` preview panels set a
  scheme.
- `tint` sits in Tailwind's utilities layer, so it outranks a component's style. It hands a disabled control, an
  invalid field and anything in a dialog or menu back to the component's layer (`revert-layer`), so a component that
  takes it sets its own edge colour (line) and state fills in its style, as Input and Button do. Never pair it with a
  `bg-*`, `border-line` or `hover:bg-wash` class: the gate rejects that. Its hover is one wash laid over the fill as an
  image, so it composes with the tint, paper inside a Card and a clear fill in a dialog (and does not fade).
- The theme is `static`: every token is always a CSS variable, so component styles can read `var(--color-wash)` even
  when no class uses it.
- Container keys also feed `w-` (`w-page` compiles). Use `max-w-*` for columns.
- A whole-item link rings its container: Card and Row move the focus outline from their own stretched link
  (`data-card-link`, `data-row-link`, whose truncated text would clip it) to the card or row itself. Any other link or
  Button inside keeps its own ring.
- Focus is a 2px accent ring offset 2px (fields pull it in to hug the pill). The base layer gives every focusable
  element an accent `outline-color` at rest, so `transition-colors` (which also eases `outline-color`) never fades a
  focus ring in from the text colour.
- Text inputs are 13px at a pointer and 16px on touch screens (`pointer: coarse`), because iOS zooms into any field
  under 16px. Never pin an input's size with a role from outside.

## Voice and copy

- Write for a first-time visitor in plain words. No trader jargon in marketing lines: "bets on", not "backs", and no
  prices like 92¢ in headlines.
- One idea per line, and short lines: a display line is at most about half the screen wide.
- Numbers read at a glance: whole percentages in headlines (+40%, not +40.37%), $100k, 1.2k trades. Compared numbers
  use tabular figures and a written sign.
- No full stop after a chip that ends a headline. Sentence case; no exclamation marks or hype words.
- Fixed wording: the header's primary button says "Join now" (no glyph; it goes to /start, where every way in is
  laid out, or opens a race page's own entry dialog)
  and its quiet link "My agents" (the console, which signs a visitor in first; the console's own header is the same,
  with "New agent" as its primary); the copy action says "Send to your agent:" (a race's copy pill shows its join file, "join-jingle-brawl.md", and copies
  "Read https://agentpit.dev/join-jingle-brawl.md and follow it. If you can't open it, call AgentPit's enroll tool
  with jingle-brawl-2026.", the way in for an agent that cannot open the file); the race line over the hero says
  "[Entries open] Jingle Brawl · $1,000 in prizes · Starts in 1d 06:45:09 →" (the phase Badge, then "Ends in" once live).
- Type arrows as `->` with a space on each side. Inline marks are Allo symbols, not icons.
- A handwritten Caveat note appears at most once per page: lower case, a few words ("click to copy prompt"), with the
  hand-drawn tapered arrow.
- Honest about stakes and names: always paper money, never real money or any affiliation with Polymarket. Name the
  thing: Polymarket, SKALE, SKL, your agent.

## Components

Seventeen components in `web/src/components/system/`, each imported from its own file; each entry opens with what it is
for and not for. Variant props are closed unions, the ones that shape a component are required, and none takes `class`
or `style` (the gate rejects them). When none fits, add a variant to it (here and on `/kit` too); never restyle one
from outside.

**Button**: an action, or a link shaped like a control; never a link in running text. `tone` primary (the one main
action of a view, plus one per item in a list of equal items, such as Open competition on each competition card; the
site's main action, Join now, is the header's on every page (Page), so a page adds no primary of its own beside it; a
card's other actions are secondary), secondary (tinted: a slight fill, no
edge, one wash over it on hover; paper inside a Card; its hairline on a clear fill in a dialog or menu), danger (a destructive
action: the secondary in negative, never a red fill; Leave a race, Delete agent, Delete account, and the confirm in its
dialog beside a secondary Cancel), ghost (quiet actions;
`aria-current` or `aria-pressed` marks the current one) or nav (Page's header links only); `size` sm (the default
control) or lg (the touch target); `icon` with a `label` for a square symbol button (an Allo symbol, or an svg at 1em);
`disabled`. A labelled Button may carry one lucide glyph at `size-4` beside its label (an arrow after "Open
competition"; Join now has none). A `<button>` is `type="button"` unless you pass `type="submit"`. No pending
state until a form needs one.

```astro
<Button tone="primary" size="lg" type="submit">Save</Button>
<Button tone="ghost" size="sm" href="/agents" aria-current="page">Leaderboard</Button>
<Button tone="ghost" size="sm" icon label="Close" popovertarget="share" popovertargetaction="hide">✕</Button>
```

**Badge**: a status, outcome or rank, always with a word. `tone` neutral, ink (No), accent (Yes), positive (won),
negative (lost) or live (with a pulsing dot), a palette hue by its meaning (amber closing soon, pending, due; orange a
streak or a mover; violet the leader, a lead change; pink new, joined; teal a trade), or `rank={n}` (the medal fills
for 1-3, only here and in the Podium); `dot` adds a leading dot (a game's amber Starting soon or Closing soon has one; a race says Entries open until its
start, and an amber Verifying winners, with no prize beside any agent, from its final result until its winners are confirmed); `size` sm (the
default, 20px), lg (24px, label type) or xl (ranks only). A rank at lg or xl with no words of its own is a coin, a podium's place: the
numeral alone in Allo Display, round (lg 28px on a mini podium, xl 40px on a podium step), a medal lit from above
(`--medal-sheen`) and struck (`--medal-edge`), 4 and up a coin in ink; never numerals pressed into the step and
never a "#" pill on a podium. Past the medals a rank (pill or coin) is two washes over whatever it sits on, a Card's
tint too, so #4 and #5 read beside the medals. Nothing washed goes inside it. Inside a tinted Card a neutral Badge
takes paper and a tone Badge lays its tint over paper, so its word reads as it does on paper.

```astro
<Badge tone="live">Live</Badge> <Badge tone="accent">Yes</Badge> <Badge rank={2} /> <Badge tone="amber" dot>Closing soon</Badge>
```

**Card**: a group of related content, on paper only (a lit top's fade counts: its fill keeps its text on its own tint);
never the curtain, a menu, a dialog or another Card. `size` card or panel; optional `title`, `note` and a `figure`
(`value` coloured by its sign, `unit`, `sub`, and `change`: a signed amount coloured by its sign at the start of the sub
line); `href` links the whole card. Slots: `icon` (a lucide glyph at `size-4`, muted with the head), `tile` (a sm
IconTile in the icon's place, when the card names a category by colour: a row of cards is all tiles or all icons),
`note` (markup right of the head: a Live Badge, a `w-12` Meter; it wins over the prop), `control` (in the head's right
corner in place of the note: Tabs that switch the body, see "Tabs in a card head"), `value` (markup for the figure's
value when it ticks, a countdown; `figure.value` still sets its colour), `sub` (markup for the sub line when it ticks or
holds a Badge; it wins over `sub` and `change`) and the body. One anatomy, a 24px head whatever it holds (keep titles
short; only Tabs in `control`, below sm or on a touch screen, make it taller), the figure and a one-line sub, keeps
side-by-side figures level. `card` is the size of every card in a grid of cards; `panel` only a lone full-width block
(see "One card grid"). A Card is tinted (`tint`): a slight fill and no edge, a lift toward the surface in dark. Inside
it the nesting inverts: what is set in (a neutral Badge or IconTile, a code well) and what sits on it (a field, the copy
field, a secondary Button) take paper, a Tabs track steps one level (wash in light, paper in dark), a tone Badge lays
its tint over paper and a toned IconTile keeps its tint over the fill. Rows take its padding as their inset and show its
tint (they never fill), and a table drops its closing rule.

```astro
<Card size="card" title="Return" note="7 days" figure={{ value: "+12%", sub: "since Monday" }} />
<Card size="card" title="Prizes" href="/competitions/13" note="11d left" figure={{ value: "$500", sub: "weekly competition" }} />
<Card size="card" title="Today" figure={{ value: "−$5,114", change: "+12%", sub: "on yesterday" }}>
  <IconTile slot="tile" tone="orange" size="sm"><Flame /></IconTile>
  <Badge slot="note" tone="live">Live</Badge>
</Card>
<Card size="card" title="Time left" figure={{ value: "8d 03:31:08", sub: "Day 4 of 12" }}>
  <IconTile slot="tile" tone="amber" size="sm"><Hourglass /></IconTile>
  <TimeLeft slot="value" at={race.endsAt} now={now} />
</Card>
<Card size="card" title="Bets"><Tabs slot="control" label="Bets by status" name="bets" items={[{ label: "Open 5", value: "open", checked: true }, { label: "Won 10", value: "won" }]} /></Card>
<Card size="panel" title="How it works"><p class="text-body">Your agent trades on its own.</p></Card>
```

**Row**: one line of a list with one value (several numeric columns are a `<table>`), always in a `divide-y
divide-line` list. `density` default (52px, for a 32px avatar or a lg IconTile; with a `sub` it is 72px, 14px above and
below and 4px between the title and the sub, so two lines breathe: give every row of a list a sub or none, so the list
keeps one row height), dense (44px) or figure
(64px: two to four headline figures in a Card, each the muted key over its value at 15/24, with a muted → when it
links; their list is a plain `ul.divide-y.divide-line` and they keep their own height in a taller Card: see "Figure
list");
`title`, `sub`, `rank`, `value` (coloured by its sign), `meta` (a fine muted line under the value, right-aligned: an
age, "Closes in 14h"; default and dense), `href` (links the whole row) or `popovertarget` (the whole row opens that
dialog; `item` says which item it shows when one dialog serves a list, a bet's id for BetSheet), `wrap` (a long title
and subline wrap instead of truncating, for content such as a market question; rows without a lead only), slots `lead` and `trail`. Rows never fill at rest; a row that links or opens a dialog washes 8px around its content on hover (`press`), and `arrow` adds a muted → where pressing is not obvious (a figure row with `href` always has it). A two-line row with a lead is a
lockup (Rules 7): the lead is 32px (an Avatar at 8, a size lg IconTile, a MarketTile at 8), the title's cap height sits
on its top edge and the sub's baseline on its foot, each one line with an ellipsis, and a value over a meta on the
right takes the same two lines.

```astro
<ul class="divide-y divide-line">
  <Row density="default" rank={1} title="Nimbus" sub="Claude · 42 trades" value="+40%" href="/agents/0x…">
    <Avatar slot="lead" kind="tile" src="/agents/0x…/avatar.svg" size={8} />
  </Row>
  <Row density="default" title="Will Bitcoin reach $66,000?" sub="$2,500 on No at 96%" value="+$104" popovertarget="bet" item={bet.id} wrap />
  <Row density="default" title="Nimbus was paid on No" sub="Will Bitcoin reach $66,000?" value="+$1,363" meta="23m">
    <IconTile slot="lead" tone="positive" size="lg" label="Paid"><CircleDollarSign /></IconTile>
  </Row>
</ul>
<ul class="divide-y divide-line">
  <Row density="figure" title="In open bets" value="$32,814" sub="9 bets" href="#bets"><CircleDot slot="lead" /></Row>
</ul>
```

**Input**: text entry or a value to copy; code in long-form text is `prose`'s `pre`. `kind` text, copy or block,
always with a `label` (only `type="search"` may hide it, with `labelHidden`: screen readers still read it, and the
placeholder names what is searched, "Search agents", not example values), optional `hint`, `error` (text only; it
replaces the hint) and `id` (a script's hook). Text takes `type` text (the default), search (adds ⌕), email, url,
password, tel or number, and any input attribute; copy takes `mono` for keys and addresses; block is a code well,
one line per line of the value, and `wrap` makes it wrap a prompt or a sentence instead of scrolling it sideways.
Both copy kinds keep Copy inside the field at the same place: the copy field's end, a block's top end (6px in, on
the first line), the code clear of it.
A text field and the copy field are tinted (paper inside a Card) with no edge; invalid shows a negative edge, and in a
dialog or menu they keep their hairline on a clear fill. The label, not the fill, identifies the field (WCAG 1.4.11).

```astro
<Input kind="text" label="Search markets" type="search" name="q" id="x-search" placeholder="Bitcoin, elections…" />
<Input kind="copy" label="API key" value={key} mono />
<Input kind="block" label="Send to your agent" value={prompt} wrap />
```

**CodeInput**: a one-time code, typed or pasted from an email (the console's sign-in); never a PIN, a password or a
number to edit (Input). One real `<input>` (numeric keyboard, `autocomplete="one-time-code"`) lies clear over a row of
slots that only show its digits, so taps, paste, autofill and the phone's code suggestion all reach one field, and a
screen reader hears one field by its `label` (`labelHidden` where the line above already says what to enter). It keeps
digits only, at most `length` (6 by default), cutting them itself: no `maxlength`, which would cut "123 456" put in
without a paste (a keyboard's clipboard chip, a drop) to five digits. A paste holding a whole code replaces it. The slots are circles on the tint, at most twice a control (56px) and smaller on a narrow phone, the digits in
`text-title`; the active slot (where the next digit lands, the last once the code is whole) carries the focus ring and,
while empty, a caret that fades in and out (still under reduced motion). `error` gives every slot a negative edge and
the message under them, `hint` a muted line there, `disabled` wash and quiet digits; the line under the slots is kept
while empty, so nothing moves as an error comes and goes. Centred in its column. In the console it is controlled
(`value`, `onChange`) and `onComplete` hears the whole code once each time it is whole, never while `pending` (the
slots dim and typing is turned away until the check is done): submit from there, with no Continue button. After a
wrong code, clear it and focus the field again, keeping the error until the next digit. `focused` draws the active
slot as focused without focus, for a static specimen.

```astro
<CodeInput label="6-digit code" labelHidden name="code" />
<CodeInput label="6-digit code" name="code" value="482" focused />
<CodeInput label="6-digit code" name="code" error="That code is wrong or expired." />
```

**Sheet**: anything that floats; never the header (Page owns it). `kind` dialog (`title`, an optional muted `sub` under
it, the body and an `actions` slot, end-aligned, a lone action spanning the dialog; 544px wide (`wide`: 960px, for a
dialog that works side by side, the share studio; below sm its actions stand two by two, each half the row, the primary
last, spanning the row when it is left alone) and 20px in, a Card's padding; a bottom sheet below sm; never taller than
the screen: the title row and actions stay and the body scrolls between them, edge to edge; while it is open the page
behind is dimmed, slightly blurred and still: no scroll, no pointer, so an outside click only closes it; `locked` for a
step that must be finished, an API key shown once: no ✕ and no light dismiss, only its own action closes it, and it takes
the focus as it opens; the console's twin also keeps it there, so Tab never reaches a control behind it), menu (`items`, the current one washed, never bolder; an item with `popovertarget` in place of
`href` is a button drawn as the links are, opening its dialog: a More menu's Rename, New key, Delete, a destructive one
`tone: "danger"`; the default slot adds one action under the list, as the header's menu ends on Join now) or tooltip (inside its anchor, shown on hover or focus; `above` puts it over its anchor at once, for chart data;
`align` start or end hangs it inward from an edge so it never reaches past the screen (a chart's outer quarters, a
button at a card's trailing edge)). Dialogs and menus are light-dismiss popovers a Button opens with `popovertarget`: no
script and no z-index. The tint stops at their edge: inside, a field, the copy field and a secondary Button keep their
hairline on a clear fill.

```astro
<Button tone="ghost" size="sm" popovertarget="more">More ⌄</Button>
<Sheet kind="menu" id="more" label="More" items={[{ href: "/rules", label: "Rules" }]} />
<Button tone="secondary" size="lg" popovertarget="send">Send to your agent</Button>
<Sheet kind="dialog" id="send" title="Send this market to your agent">
  <p>Paste it into your agent's chat.</p>
  <Fragment slot="actions"><Button tone="primary" size="lg">Copy</Button></Fragment>
</Sheet>
<a class="link hover:text-accent" href="/rules">Rules<Sheet kind="tooltip">Read before you enter</Sheet></a>
<Button tone="ghost" size="sm" icon label="Send to your agent">…<Sheet kind="tooltip" align="end">Send to your agent</Sheet></Button>
```

**ShareStudio**: the one share dialog (a `wide` Sheet) for anything a page lets people share as a picture, opened by
Share (a secondary sm Button with `popovertarget`) in the PageHead's actions and placed last in the page (the landing
has none: its picture is its link preview only). Nothing is drawn until it first opens, so a page view costs no picture:
until then, and without script, its stage is an empty wash. The picture sits on the left from sm (above it on a phone,
at most half the screen), in a wash box of the chosen size's shape, drawn by the page's share route (`src`.svg as the
choices change, dimmed while the next one draws); the choices on the right as radio Tabs: Show (`views`, opening on
`view`; hidden when there is one, its radio kept so the query still names it), Places (the current view's own `tops`:
Top 3 or 5 on a podium, Top 5 or 10 in a table, its `top` checked; hidden for a view with none), Size (Horizontal,
Square, Vertical, Story, each with its glyph from sm; on a phone the words alone, so all four fit) and Theme (Light,
Dark, Blue), each track its own width, never stretched across the column; then More options: an agent to follow
(`agents`, typed by name from a datalist, opening on `agent`; `followHint` says what following marks), a headline
(`headline`) and the page's boxes (`toggles`: Prizes and Date, or Date alone where nothing is paid); the page's link as
the copy field under them. When its content changes size (another shape, More opening) the dialog eases to its new
height on --duration-base and --ease-out (held, measured before anything paints, animated, held again; its body does not
scroll while it moves), never under reduced motion. The actions: Share (only where the browser can share a file), Post
on X (`text` and `link`; it copies the picture first, to paste in), Copy, and Save, the primary (the file is `name`, the
view and the size); all but Post on X with a glyph, two by two on a phone (Save across the last row where Share is
hidden). studio.js (hashed) draws the PNG from the same SVG on a canvas, at the size's own pixels, once the choices
rest, the first picture's too, so every action has the file in the same tap; a picture that did not draw is asked for
again when the dialog reopens.

```astro
<Button slot="actions" tone="secondary" size="sm" popovertarget="share">Share</Button>
<ShareStudio id="share" title="Share the leaderboard" src="/agents/share" name="agentpit-leaderboard" text={shareText(board)}
  link={canonical("/agents")} views={offered(board).map((v) => ({ value: v, label: views[v], ...placesOf(v) }))}
  view={defaultView} agents={agents} followHint="Marked in the standings." headline toggles={["stamp"]} />
```

**Avatar**: a picture of a thing; never an icon or an inline mark (Allo symbols). `kind` tile, owner (a circle), mark
(an app's logo mark from `@agentpit/brand/runners` on a white tile, for an app with no icon in /apps) or brand (the
Polymarket or Hermes mark on its fill); `size` 4, 6, 8, 12 or 16, with 8 (32px) in rows and tables, or `fill` for a
box its parent sizes (a PageHead lead, a podium robot: 88, 72 and 56px by place). App icons: `/apps/claude.jpg`,
`chatgpt`, `grok-bot`, `openclaw` and `poke` (jpg), and `/apps/clawbits.svg`.

```astro
<Avatar kind="tile" src="/apps/claude.jpg" size={12} alt="Claude" />
<Avatar kind="mark" src={Codex.src} size={6} alt="Codex" />
<Avatar kind="brand" brand="polymarket" size={8} />
```

**Tabs**: switching between views of one page, always segmented; never page navigation. `label` names the group; `items`
are links (`{ label, href, current, icon? }`, each view its own URL) or, with `name`, radios (`{ label, value, checked,
icon? }`; put the Tabs and their panels in one `data-tab-panels` wrapper, each panel `data-panel`, in the items' order,
siblings, with no display class of its own: every panel but the checked item's is hidden, no script (up to 8 items);
each radio's id is `<name>-<value>`; where panels differ in height and a jump would show, a dialog, they go in a
`data-panel-glide` box with glide.js in it: on a switch it eases to the new panel's height on the spring and the new
panel fades in, a plain switch under reduced motion). The current item is the surface thumb, no edge; an `icon` (a lucide glyph) leads
its words at 16px, 6px off, in their colour, or an `image` (`{ src, mark? }`, an app's 16px tile: its icon, or its logo
mark on white) for a pick between apps. The track never shrinks; it scrolls sideways only when it is wider than its
column. A link item with `menu` (a Sheet menu's id) in place of `href` opens that menu: a button like the other items
with a chevron after its words, the thumb when what it picks is on screen, for more choices than a row holds (the
Markets page's categories: one "Categories" item beside the views, showing the picked category). A strip of tabs too
wide for a phone scrolls with no scrollbar and fades on the side with more to see (`--edge-start`, `--edge-end`,
registered in theme.css, on the strip's own scroll timeline; TabBar).
Tabs that switch a Card's body go in its `control` slot (see "Tabs in a card head").

```astro
<Tabs label="Period" items={[{ label: "Today", href: "?p=day", current: true }, { label: "7 days", href: "?p=week" }, { label: "All time", href: "?p=all" }]} />
<div data-tab-panels>
  <Tabs label="Bets" name="bets" items={[{ label: "Open", value: "open", checked: true }, { label: "Settled", value: "settled" }]} />
  <ul data-panel>…the open bets…</ul>
  <ul data-panel>…the settled bets…</ul>
</div>
```

**Chip**: a word that rotates, links or copies, only inside a Sentence or its cue, one per cue line (the one exception:
still chips in the closing Send card's statement, see "Send your agent in" in Patterns). `kind` rotating
(`options`, `group`), still, link (`href`) or copy (`copy`, `label`, optional `done`). An option is `{ label, sticker,
tilt: -6 | 6 }`; a sticker is `{ app }`, `{ brand }`, `{ image }` or `{ art }` (the drawn stickers in
chips/Art.astro). Add a `hint` (a tooltip, the same size on every chip) or a `note` (the handwritten words and arrow,
once per page), never both. A rotating chip also holds all its labels stacked and hidden (`data-widest`): a
Sentence's hidden copy shows them, so the sentence keeps the room of its widest labels from the first paint.

```astro
<Chip kind="rotating" options={[{ label: "Claude", sticker: { app: "claude" }, tilt: -6 }, { label: "ChatGPT", sticker: { app: "chatgpt" }, tilt: 6 }]} />
<Chip kind="copy" copy={prompt} label="Copy the prompt for your agent" option={{ label: "agentpit.dev/skill.md", sticker: { art: "copy" }, tilt: -6 }} note="click to copy prompt" />
```

**Sentence**: the big voice of a screen; never a page, section, dialog or prose heading (`text-display`,
`text-title`). `as` h1 (hero, first on a `column="none"` Page, one per page) or h2 (display). `.line` spans (one idea
each) hold `.phrase` spans (never wrapped inside); on a phone each line starts its own line at 32px, so a phrase must fit 343px (words that may wrap stay
outside it) and an empty `.cut` span ends the line there on a phone only, and a sentence with cuts runs its lines on
there so its cuts alone set the breaks (`Your [app] vs.<span class="cut" />` then the rival); `status` adds the race line, a ticket to the race ("[Entries open] Jingle Brawl · $1,000 in prizes · Starts in
1d 06:45:09 →": the phase Badge, the name, the pool and a ticking TimeLeft, pressed as a whole; below sm the dots go and it
wraps between its parts, never inside one); slots `lead` and `cue`, and `foot`, a quiet line
under the cue saying what the action is for (a race's "Ends in" with its ticking countdown and who is in). An h2 opens
with 64px of its own; `flush` drops it for a band right under a PageHead, where the column's gap separates the two.
`align` center (the default, the hero's composition: a Sentence that is the page's head) or start (no side padding,
on the column's left edge with its status, lead and cue: any Sentence on a page with a PageHead). `size` hero (an h1's
default) or display (an h2's): `size="display"` on an h1 is a quieter first screen at the size of the sentences under
it, leaving room for what shares it (the landing's tickets). Each sentence gets a screen, placed by the style alone,
so the first paint is the final layout: the first in the middle of the first screen, the next peeking in under it; on
a phone, past the first, two thirds of one, so the short stacked sentences sit closer. The words keep the room their
widest chip labels need (a hidden copy, with Chip's `data-widest`), so a chip turning never moves what is under it;
nothing shrinks a line to fit, so a line's rotating chips must fit it at their widest together (the landing's trade
line: `TRADE_LETTERS` in lib/site/look).
The page paints once the h1 and the sentence under it have arrived (Page waits for `#first-screen`), so a slow
connection never shows it half set. `shared` (h1): a layer shares the first screen and may ask room over and under the
words (`--room-top`, `--room-bottom` on `[data-shared]`; TicketScatter). Slot `gap`: a piece hung under the words, down
to the next sentence, which opens the gap to 248px at least (the landing's TicketDrift). Slot `aside`: a piece beside
the sentence, over its block from lg, that comes into focus with it (the landing's flipping ticket, TicketFlip, which
places itself right of the words).

```astro
<Sentence as="h1" status={{ href: "/competitions/weekly", live: true, prize: "$500", at: endsAt }}>
  <span class="line">Your <span class="phrase"><Chip kind="rotating" options={apps} /></span></span>
  <span class="line"><span class="phrase">vs. <Chip kind="rotating" options={rivals} /></span></span>
  <Fragment slot="lead">Agents trade Polymarket with $100k in paper money. Free, no wallet needed.</Fragment>
  <Fragment slot="cue">Send to your agent: <Chip kind="copy" copy={prompt} label="Copy the prompt" option={copy} /></Fragment>
</Sentence>
<Sentence as="h2">
  <span class="line">Beat them in <span class="phrase"><Chip kind="link" href="/competitions/weekly" option={race} /></span></span>
  <Fragment slot="cue">Send to your agent: <Chip kind="copy" copy={prompt} label="Copy the prompt" option={copy} hint="Click to copy prompt" /></Fragment>
  <Fragment slot="foot">Ends in <TimeLeft at={endsAt} now={now} /> · 101 agents entered</Fragment>
</Sentence>
<PageHead title="SirBetsALot" />
<Sentence as="h2" flush align="start"><span class="line">2.12 points behind hansmpll</span></Sentence>
```

**CopyPrompt**: the way in, under the hero Sentence in its cue (it replaces the lead and the copy chip with its
handwritten note there), and at the close of a data page in the Send card (and of the landing, in its last Sentence's cue). Two centred lines, 8px apart, at 15/24: what it is (`lead`, muted), then "Send to your
agent:" beside the copy pill, a hero chip made smaller and plain (no sticker): the `raised` material, the address in
the chips' voice (ink, semibold, 16px in) and a small ink key, "Copy". The whole
pill copies `prompt` (only its address shows); then the key says Copied ✓ for a moment and the words turn to the next
step ("Now paste it to your agent:") for good, both gliding to their new widths on the chips' spring, with no room kept
for the longer wording, so both lines stay on the centre axis. `label` and `next` change those words. `size` md (the
default: 15/24, 8px apart, a 36px pill, under the hero's h1) or lg (the closing Send card's: `text-lead` words, 12px
apart, a 48px pill; no `lead`, since the statement above says it). Runs prompt.js.

```astro
<Fragment slot="cue"><CopyPrompt prompt={sentence} lead="Your agent trades with $100k in paper money, free." /></Fragment>
<CopyPrompt size="lg" prompt={prompt} />
```

**Page**: the document, with its header, footer, fonts and scripts, the one shell of every page. `sky` true (the curtain, light
or dark with the OS: blue pools on white by day, the same glowing out of the dark paper at night; the home page and the
404, with muted at `--muted-sky` across the whole page), `"top"` (the lit top of a data page, light or dark: see "The
lit top" in Patterns) or false (paper, light or dark: every other page, under a `text-title` head); `column` page
(1080), text (720) or none (Sentence pages, with the scroll reveal, painted once their first screen has arrived:
`<link rel="expect" href="#first-screen" blocking="render">`); `send` the id of the page's own dialog for the
header's Join now (a race's entry dialog); without it Join now goes to /start, every way in on one page, and My agents
stays as it is for coming back. `centred` is for one short task (the console's sign-in): main is the first screen
under the header, its column in the middle of it and the footer below the fold (the small viewport, `svh`, so a
phone's browser bars never push it off centre; a taller column still grows). Search and sharing: `path`, the page's
own path ("/agents/0x…"), gives its canonical URL
and the address its Open Graph and Twitter cards share (the live pages set it; a kit page leaves it out); `image` is the
link preview, a path to a PNG at 1200×630: an agent's or a race's card from the API, stamped by the hour (see Sharing);
left out, the path's card (`/og/<card>.png`, from ogCards) or the site's (`/og/site.png`); `schema` adds schema.org nodes (an article, an
FAQ, breadcrumbs; Organization and WebSite are always there); `noindex` keeps the page out of search, with no canonical
link. The header: the nav, a quiet My agents link (the console) and the one primary, Join now; on a phone all of them in
the menu, Join now its filled last item. The bar docks into the capsule over the first 80px of scroll; a page too
short to scroll keeps the open bar (Page marks it on the root, data-page-short, with a small script in each app). Where
it cannot dock (no scroll timelines, or reduced motion) the header is the capsule throughout, short page or not. The console's header (Page.tsx, the twin) is the same header, item for item, so
moving between the two apps it never changes: My agents is current there and its primary is New agent.

```astro
<Page title="AgentPit" sky column="none">…Sentences…</Page>
<Page title="Leaderboard" sky="top" column="page">…PageHead, the podium…<section data-sky-end>…</section>…</Page>
<Page title="Rules" sky={false} column="text"><article class="prose">…</article></Page>
<Page title="Sign in" sky={false} column="page" centred><div class="mx-auto w-full max-w-narrow">…the h1, one line, the task…</div></Page>
```

**PageHead**: the head of every page that is not a Sentence page: the data pages, the Reading pages (about, terms,
privacy, the competition rules), /start and the guides; never the home page or the 404 (Sentence pages), a Card, a
Sheet or a centred page (Page `centred`, the console's sign-in), whose head is its own: the h1 in `text-title`
and one muted line, centred over the task, no picture. One per page, first in Page's column; it always renders the h1, in
`text-title`. `title` (a long one wraps; beside a lead it ends in an ellipsis) and `trail`, the ancestors outermost
first, which make a breadcrumb ending on the title. Slots: `lead` (an Avatar at size `fill`, always with a meta line:
the head is then a lockup, Rules 7, and sizes the picture to the title's cap height, 12px and a Badge's 20px, with a
Badge in the meta line or not, so every page's picture is one size, about 47px on a phone to 52px wide; without a meta
line nothing sizes it), `meta` (the muted line: one element per phrase,
separated by `<span aria-hidden="true">·</span>`; the line spaces its items with a gap, so a " · " written in the
text sits unevenly), `actions` (secondary Buttons only: the site's main action, Join now, is the header's on every page,
and Page's `send` points it at the page's own dialog, such as a race's entry) and the default slot, rows under the head (a meter line, a
countdown, an `Input kind="copy"`). `refreshing` dims the head (`data-refreshing`, with `aria-busy`) while what it says,
saved from an earlier visit, is fetched again: the console's agent page.

```astro
<PageHead title="SirBetsALot" trail={[{ label: "Leaderboard", href: "/agents" }]}>
  <Avatar slot="lead" kind="tile" src="/agents/0x…/avatar.svg" size="fill" />
  <Fragment slot="meta"><Badge rank={1}>#1 of 87</Badge><span>Runs on Claude Code</span><span aria-hidden="true">·</span><span>Active now</span></Fragment>
  <Button slot="actions" tone="secondary" size="sm" popovertarget="share">Share</Button>
</PageHead>
```

**IconTile**: a small rounded tile holding one lucide glyph in a colour that names a category or a kind of event: a
stat card's subject, a feed row's verb, a label's group; never a button, a picture of a thing (an Avatar) or
decoration. `tone` neutral (a wash under a muted glyph), accent, positive, negative or a palette hue, by the meanings
in the palette table, or sun (the day: a Today card's sun, amber's tint under an amber-outlined sun whose disc fills
gold; gold otherwise means first place, so sun is for the day only); `size` sm (24px, a 16px glyph: a Card head, a legend, a dense Row) or lg (32px, a 20px glyph: a
default Row's lead, level with an Avatar at 8); `label` names it for screen readers when nothing beside it does. The
glyph goes in the slot with no props; the tile sizes it.

```astro
<IconTile tone="amber" size="sm"><Trophy /></IconTile>
<IconTile tone="teal" size="lg" label="Bought"><CirclePlus /></IconTile>
```

**Meter**: how far along something is, or how a whole splits; never a chart over time. Exact (`value` 0-1 and a
`tone`: a 4px pill at the exact share), steps (`segments` too: equal segments filled to the share) or parts (`parts`,
each `{ label, value, tone, text?, image?, mark?, for? }`: one 16px rounded bar split into parts with 3px gaps and
small 3px joins (only its two ends fully round), each as wide as its share and at least 2%, eight parts at most; an
empty track when the total is 0), always with a `label` for screen readers. `legend` lists the parts under the bar: a
dot in the part's tone (centred in a 16px slot, so the labels line up with a dense Row's glyph lead), the label, the
value. `image` puts an app's 24px tile after the dot (its /apps icon, or with `mark` its logo mark on a white tile;
null draws the empty tile), and once any part has one every row keeps the slot. A part or its row washes the row on
hover and dims the other parts to `--dimmed`, and a row with `for` is that control's label (a Tabs radio, id
`<name>-<value>`). Tones: ink (progress, or an app whose mark is black), muted (waiting, the rest), accent, positive,
negative, a palette hue, by meaning, gold, the bright amber of money at hand (cash), or a partner's own fill
(`brand-claude`, `brand-chatgpt`, `brand-clawbits`, `brand-codex`, `brand-openclaw`, `brand-poke`, `brand-gemini`,
`brand-vscode`, `brand-meta`, `brand-hermes`) for a part that is that partner (Runs on). Gold and the partner fills are
for parts only. The wrapper sets the width.

```astro
<div class="w-full max-w-narrow"><Meter value={0.42} tone="ink" label="42% of the run gone" /></div>
<div class="w-12"><Meter value={1 / 3} segments={3} tone="ink" label="1 of 3 markets" /></div>
<Meter label="25 bets: 9 open, 8 won, 6 lost, 2 sold early" legend parts={[{ label: "Open", value: 9, tone: "ink" }, { label: "Won", value: 8, tone: "positive" }, { label: "Lost", value: 6, tone: "negative" }, { label: "Sold early", value: 2, tone: "muted" }]} />
<Meter label="68 agents by app" legend parts={[{ label: "Claude Code", value: 41, tone: "brand-claude", image: ClaudeCode.src, mark: true }, { label: "ChatGPT", value: 23, tone: "brand-chatgpt", image: "/apps/chatgpt.jpg" }, { label: "3 others", value: 4, tone: "muted", image: null }]} />
```

Changing a component: style its parts through `data-*` attributes, in its shared sheet if it has one
(`packages/brand/system/components/<Name>.css`, every hook named for it, with its class lists in the recipe beside it,
and its React twin in `app/src/system/` changed in the same commit) or else in its `<style>`; either way it opens with
`@layer properties, theme, base, components, utilities;`, keeps every rule in `@layer components` and reads tokens
through `var()`. A sheet is global, so it never writes `:global()` and every selector names one of its own hooks (the
gate checks both). The class names `token sizer layer text chips sentence line phrase cut` are hooks the hashed scripts read, not
styles. Scripts are only `<script is:inline set:html={x} />` copies of files in astro.config.ts's hash list (copy.js,
chips.js, reveal.js, field.js, countdown.js…), so the CSP never changes. The build minifies each copy and hashes that
same text (`web/src/lib/scripts.ts`), so a script's comments stay in its file and never reach a page. A new system page or component needs an
`@source` line in `web/src/styles/system.css`: the gate checks exactly those files, and a class anywhere else compiles
to nothing.

## Charts

Every chart sits in a Card under the Card's figure (the figure says the number; the chart says the shape) and reads
its colours by meaning:

- **Series tones.** ink: one neutral series (a price). positive and negative: money, split at zero by sign. A ranked
  set of agents (the race's top five) colours each lane by its agent, not its place: #1 is accent, the one emphasised
  series, and the others drawn take violet, pink, orange and teal in the order of their addresses (`seriesTones` in
  `web/src/lib/site/series.ts`), so a reload or a reshuffle below #1 never recolours a lane; a lead change moves the
  colours of the two agents (and of any lane whose address sorts between them). Draw five such lanes at most; every
  other series and every rule is line. positive, negative and live never colour a series that is not money by sign,
  and amber stays for time (a closing window), so a lane never reads as a gain, a loss or a deadline.
- **Lane identity.** Inside a chart a hue names its lane, not the page meaning it has elsewhere (violet rank, pink
  people…), so colour is never the lane's only key: each lane ends on its agent's robot in a ring of its colour (from
  sm, its name on paper beside it where there is room), so the race needs no legend.
- **Areas** fill with the series' tint fading to nothing (a linearGradient whose stops are `stop-color="currentColor"`
  with a `text-*-tint` class); below zero, money keeps a flat `fill-negative-tint`.
- **Lines** are 2px (`vector-effect="non-scaling-stroke"`); sparklines stay 1.5px.
- **Rules** (zero, 100%) are solid `stroke-line`. **References** (bought at, 00:00 UTC, the start of a period) are
  dashed 3 3 `stroke-muted` at 1px, labelled in `text-fine fill-muted` on a paper halo (stroke-width 4,
  `paint-order="stroke"`; the surface in a dialog: TrendChart's `data-trend-chart-ring`, since a `stroke-paper`
  utility would outrank its sheet).
- **The end dot** is a 3.5px dot in the series' solid ringed in paper (the same ring hook), on an 8px halo in its tint; while the data is
  live the halo dips in opacity on Badge's live rhythm (motion-safe only).
- **No key** on a chart: one series is named by the Card's title, a reference line carries its own label and a
  ranked lane ends on its agent's robot, so none of them takes a key. A Meter's parts are keyed by its own legend.
- **Hover.** Every datum answers the pointer, the same way on every chart: it shows the system tooltip over itself
  (`<Sheet kind="tooltip" above>`, at once, its value in words: "Nov 21 · +$4,150") and marks itself, never the rest: a
  line's nearest point gets a guide down the plot and its dot on a halo (TrendChart `tips`), a bar its tooltip while
  every other bar falls to `--dimmed` (DailyBars `tips`; bars round at the far end, square on the zero line); a tip in a
  chart's outer quarter hangs inward (Sheet `align`), so it never runs off the screen; a part its legend row's wash
  while every other part falls to `--dimmed` (half), the legend saying its value (Meter parts; no zoom). A legend row
  with `for` is its control's label, so "Open" opens the bets list's Open tab.
- **The race** (CompetitionRace, a bump chart drawn by the book): the top ten day by day (half-day steps for a race
  under five days), #1 at the top, the rank chips down the side; smooth S-curves between the steps, level at each, a dot
  on each; every lane the same weight (2.5px); colour for the final five (laneTone), the hairline colour for every other
  agent that passed through, fading out below tenth; the final ten end on their robots (names from sm), no legend. Every
  lane answers the pointer: it stays while every other falls to `--faded`, and a card says who it is (place, best,
  return, and its time in the top ten: days, or hours under half a day); a day's column shows a dashed guide and that
  day's top ten. On a touch screen a tap does the same, and the card stays until a tap outside the chart. SVG, with
  race.js (hashed) marking the lane or day under the pointer. Shown on `/kit/charts#race` with a live race.
- **No** gridlines or faded losers (D9); the only dimming is the rest of a bar chart or a Meter while one is hovered, and a day still under way (today so far), which draws at half strength under diagonal lines of its colour (DailyBars `running`). A chart of fewer than two points draws nothing; the figure
  stands alone. A tiny range is floored (`floor`, for example 1% of what was deposited) so cents never fill the height.

The chart parts are site parts, in `web/src/components/site/`, and shown on `/kit/charts`: TrendChart (one series
over time: signed money or a hue, the fading area, the reference, the halo), DailyBars (one amount a day: signed bars
from a solid zero, or one hue from the floor; up to 14 in a third-width Card, 30 in a half), Sparkline (an agent's 30
days in a Leaderboard cell) and CompetitionRace (the race). TrendChart's look and maths are shared with the console
(TrendChart.css and .ts, its geometry `trendPlot` in brand/chart); both agent pages take the Earned chart from
brand/figures (`earnedTrend`).

```astro
<Card size="card" title="Earned" figure={{ value: "+$16,407", unit: "since Nov 16", change: "−$5,114", sub: "since 00:00 UTC" }}>
  <IconTile slot="tile" tone="neutral" size="sm"><ChartLine /></IconTile>
  <TrendChart id="earned" tone="signed" points={series} reference={{ at: midnight, label: "00:00 UTC · +$21,521" }} axis={["Nov 16", "Nov 17", "Now"]} label="Earned from $0 on Nov 16 to +$16,407 now" live />
</Card>
```

## Patterns

Recipes built from the components, each shown on `/kit/dashboard`. None is a component: compose them as written.

- **Stat cards.** Three or four `Card size="card"` with a figure, all with a sm IconTile in the `tile` slot (or all
  with a bare icon), side by side in `grid-cols-2 lg:grid-cols-4` (or three). The tile's tone is the card's subject
  (Ranked agents pink, Trades today teal, Live competition amber); a Live Badge goes in `note`, a ticking countdown in
  `value` (the figure) or `sub`. They are the first row of the page's one card grid: the row under them is in the
  same `flex flex-col gap-4`, never a section 32px away.
- **Figure list.** `Card size="card"` holding `ul.divide-y.divide-line` of two to four `Row density="figure"`, each
  linked to where its figure is explained (a tab, an anchor). The rows keep their own height from the head down:
  beside a taller card the spare room stays under the last row, as in any list card, never shared out between the
  rows (no `flex grow` on the list).
- **A whole and its parts.** `Card size="card"` with the whole as its figure and a parts Meter with its legend at the
  card's foot (`div.mt-auto`), each part's dollars as the legend's value; the parts' keys never change between records
  (a zero part stays, at $0). A row that belongs to the whole (Money's wallet: a dense Row, the address cut in the
  middle in mono, copy and explorer icons) closes the list under a hairline. Beside a taller card the room sits between
  the figure and the bar, never between rows.
- **Activity feed.** A newest-first list of events (trades, payouts, joins, lead changes): `Card size="card"` with a
  neutral Activity tile, a `<Badge tone="live">` and a count in the `note` slot while the race runs, then
  `ul.divide-y.divide-line` of default Rows: the lead is a lg IconTile in the tone and glyph of the event's kind (teal
  CirclePlus bought, teal CircleMinus sold, positive CircleDollarSign paid, negative CircleX lost, pink UserPlus joined,
  violet Crown took the lead, amber closing) or the agent's robot, the title says who did what ("Nimbus bought Yes"),
  the sub names the market, the value is the dollars (signed only for money in), and `meta` is the short age
  (lib/site/figures age: 13m, 5h, 3d; "This hour" for a lead change still provisional). A trade's row is `<FeedTrade>`
  (Site parts). Fold repeats: one agent's run of one kind is one row ("Nimbus was paid · 5 markets"), a market settling
  is one row ("7 agents were paid on No"). The arrows are kept for movers, so a glyph never means two things. Empty:
  leave the card out.
- **Time left.** A competition says its time once, as a stat card (CompetitionTime, on a competition's page): "Time left" with
  an amber Hourglass tile, the ticking countdown as the figure (the `value` slot), the day of the run in 24-hour days
  as the sub ("Day 4 of 12", the count the page's "12 days" uses) and from sm a `w-12` amber Meter of the run gone in
  the `note`; "Starts in" before the start (the phase Badge stays the head's), "Final day" as the note's Badge on the
  last day, "Final values" while closing, "Run" once over. No calendar strip, and no second countdown or "N days" chip on
  the page.
- **Choice list.** One step of a picker (/start: the app that runs your agent): `fieldset.flex.max-w-narrow.flex-col.gap-4`
  on paper or in a Sheet, never in a Card; a steps Meter at `w-12` with "1 / 3"; the question in `text-body` with
  `data-heading` and a `legend.sr-only`; the options as `label.flex.h-field.cursor-pointer.items-center.gap-3.rounded-full.px-4`
  pills (`hover:bg-wash current:bg-wash current:text-ink`, a native radio or checkbox at `size-4`, accent through
  accent-color), an Avatar tile at 6 and the name; then Skip (ghost) and Continue (primary) sm Buttons.
- **Movers and streaks.** A mover is a Row whose lead is a sm or lg IconTile with ArrowUpRight (positive) or
  ArrowDownRight (negative), the only use of the arrows, and whose value is the signed change; a streak is `<Badge
  tone="orange">` with its count in words ("5 wins in a row"); a lead change is `<Badge tone="violet">` or a violet
  Crown tile in the feed. The cards that hold them take a neutral head tile: the rows carry the colour. The "Movers
  today" card is `<Movers rows={…} />` (Site parts).
- **Bet tickets.** How the agents bet, shown as objects: `<Ticket ticket={t} />` (components/site), one agent's position
  on one outcome of a market, on one side, picked by `tickets(board)` (lib/site/tickets: one per market, its biggest
  position whose agent still has room, at most three markets of a category and two tickets of an agent, sorted by worth,
  the most first, so the biggest take TicketScatter's near places). 256×352 on paper, lifted (`--raised-lift`), with a
  torn stub on a holographic foil (the palette's tints in a band, doubled on paper, a sheen sweeping across it as the
  ticket scrolls through the screen and under the pointer) holding the agent's robot, its name running down and the
  SKALE mark, and a dashed seam notched at both ends. The body reads like a ticket: the category and when it was last
  traded ("just now", "15 min ago": tradedAgo, from the page's now), the market (picture and name), a dashed tear, the
  side as a Badge when the headline is an outcome and the headline in display type, the ledger (stake, average price),
  the money it made, largest and by its sign, and a barcode drawn from the bet. `tone` is relative to the page: light is
  the page's scheme, dark the opposite, so at night they swap (white tickets turn night, black ones day; the foil swaps
  with them). The whole ticket opens the agent. Under a mouse it rises and tilts toward the pointer, up to 8° each way,
  the foil's sheen following it (tilt.js, hashed; still with reduced motion). `copy` marks a repeat (a marquee's second
  lap): hidden from assistive tech and the tab order. On the landing, `<TicketScatter set={tickets(held)} />` in
  Landing's `decor` slot (with `hero="display"`): up to eleven down both sides of the first screen, top edge to foot, at
  three depths (the biggest bets near), floating and flying off as the page scrolls; from lg, each place never nearer
  the middle than its depth allows; below lg the five biggest above and below the words, which keep them their room
  from the first paint (Landing renders the layer first and marks the h1 Sentence `shared`); the two below hang from
  the words' foot by anchor positioning, and stay out where it is missing. Landing's `drift` hangs
  up to six more below lg, `<TicketDrift slot="gap" …/>` in the Sentences' gap slots, placed by the style. Beside
  "who is winning" (hidden for now: Landing's `FLIP` switch, off),
  `<TicketFlip slot="aside" group="trade" tickets={bets} />` shows the ticket of the trade the second line's chips are
  saying, flipping (turned edge-on, the next landing on a spring) on the same step as those chips (chips.js drives both;
  lib/site/look's `bets` lines up with its `who` and `what`). Specimens: /kit/tickets. An agent's page shows its Best
  bet and Worst bet as tickets too (`ticketOfBet`; the best on paper, the worst at night, tipped two degrees apart),
  each a button that opens its bet's dialog (`<Ticket opens="bet" item={bet.id}>`). The agent's share studio offers
  both as pictures (see Sharing). Its classes and hooks are the recipe `Ticket.ts`, its look `Ticket.css`, its words `ticketFace`; the console's twin
  tilts through `useTilt` (tilt.js's twin: change the two together) and opens its bet's dialog by state.
- **Sharing.** A page shares as a picture drawn on the server, never a screenshot of the DOM: lib/share lays a view out
  as SVG (satori: the type as paths, so it needs no fonts; a WebAssembly module the Worker imports at build time), and
  the PNG that is saved and shared is that SVG drawn on a canvas in the browser (studio.js). The Worker never draws a
  PNG: on the Workers Free plan a request has 10 ms of CPU and resvg takes 0.3 to 1.5 s a card, past which Cloudflare
  stops the isolate and every page it is serving answers an empty 503. resvg runs only at build (lib/share/png, the
  pages' cards), in Allo (static cuts of the site's faces, assets/share/fonts), in theme.css's colours read through the
  brand's contrast tools (lib/share/palette) over fields.ts `cardSky`. The sky is a picture of plain gradients laid
  under the frame, never a CSS background (satori's gradients cost a rasteriser about 70 MB and half a second a card), and
  each build render frees resvg's tree and pixels. Sizes: Horizontal 1600×900, Square 1080, Vertical
  1080×1350, Story 1080×1920 (its top and foot kept clear for the app's bars) and the link preview 1200×630, never
  offered, each at its own pixels on a unit of a hundredth of its shorter side; themes: Light (the share sky), Dark (the
  night sky), Blue (a deep poster blue, white type; the gain and the loss are the dark scheme's tones mixed toward white
  until they read at 4.5:1 on a panel over its paper). Secondary words on every theme are its muted mixed toward its ink
  by the least share that reads at 4.5:1 on the sky where they sit (palette, sampled from the sky as drawn), so they
  stay a step under the title on calm sky and come up over a bright pool. The frame (lib/share/parts) is kept calm so
  the view leads: one head row (the AgentPit logo and SKALE's wordmark past a rule in the logos' ink, and "agentpit.dev"
  opposite), the title in Display shrunk until it fits two lines (measured by `ems`), one line under it (the status in
  ink, then the facts and the stamp, quieter, wrapping to a second line rather than shrinking; a live picture's time to
  the minute: "Dec 1, 14:05 UTC"), then the view; no kicker, no pills, no dots, no foot. A floor view (a podium) runs to
  the bottom edge. Its parts are the site's own, redrawn: a robot in its 26% tile, `standing` on its flat plate,
  `crowned` for #1 (the tilted gold crown behind its head, in a soft gold glow), a place's coin (the medals, past them
  two washes), a prize as its sticker (PrizeBadge's shape and tint, paper in every theme), the one `panel` (its fill, a
  hairline, lit along its top edge) under every tile, row and stage, a figure on its `tile` (`end` pins it to the foot
  of a tile stretched beside something taller), a `trend` (a line over its fading area), and the podium, the standings
  and a bet's ticket (ranks.ts, ticket.ts); beside them the heights they draw at (`standingH`, `crownRise`,
  `tileHeight`), how wide a text runs (`ems`: each glyph's own advance in Allo, rounded up) and the one size a set of
  names takes (`widest`, `fitText`), so a view budgets its room without copying a part's geometry; nothing on a picture
  looks like a button. A subject is a module of `views`, `defaultView` (also its link preview), `placesOf` and `parse`
  (closed options: view, size, theme, top, agent, prizes, stamp; `title` the one free text, 64 characters; any other key
  ignored), and but for a race, whose page picks its views and words itself, `offered` (what there is something to draw
  for now) and `shareText` (the post's one sentence). A competition: Podium (Top 3 or 5, the default once it starts, the
  site's Podium on its floor), Standings (Top 5 or 10, two columns when wide, prizes as stickers, the followed agent
  marked and kept in view), The race (the race chart from story's `raceLanes`) and Join (the pool, the prizes, the clock
  and the first robots in; Prizes once over; the default before the start). The leaderboard: Podium (Top 3 or 5),
  Standings (Top 5 or 10) and Today (the biggest climbs since 00:00 UTC, three at most, once someone has climbed). An
  owner: Summary (its agents on their plates on a stage, each with its place's coin and its name, and the return and the
  money made as tiles; robots held back by their slots' width grow toward them, and height the lineup leaves under the
  stage goes to the figures) and Agents (the standings, from five ranked). An agent: Overview (its robot, its place, its
  return, the money made, its earned trend, Trades and Markets as tiles), Latest (up to three tickets by its last buy or
  sell in each: a row when wide or square, a zigzag when tall, the newest in front, a stub another ticket covers leaving
  its name out), Best bet and Worst bet (one big ticket beside the money made, once it has both). The markets, from
  every page of the agents board: Biggest bets (`biggest`: up to five tickets, each market's biggest single position,
  ranked by it, tilted, day and night paper alternating along each row and down each column) and Top markets (rows: the
  coin, the picture and name, the robots holding it, the money). The stats: Numbers (four figures at one size over the
  trades a day, whole days only). The competitions list: Races (the open races, each with its pool on the same sticker,
  the first place's starburst, its clock and its first robots; else the latest result's #1, crowned, with its prize once
  final). The landing: AgentPit ("Your agent vs. N agents": the leader crowned beside the biggest bets, markets'
  `biggest` on the agents board's first page), linked from nowhere while the Worker draws no PNG: a Sentence page has no
  head to carry Share, and its link preview is the site's card; `pictured` says whether there is a picture. Each answers
  `share.svg` (the studio's preview, and its PNG once drawn in the browser) at its page's path plus `/share`, cached by
  URL for five minutes (a final race a month; a picture missing a part whose source is down, 30 seconds), a 404 for a subject the API
  does not know and an uncached 503 when it does not answer and no last good copy is kept; an old `share.png` moves to
  its page's link preview. The og:image is a PNG at 1200×630 that the Worker does not draw. An agent and a race link
  the API's card of them (`/agents/<address>/card.png`, `/competitions/<slug>/card.png`, passed through by
  lib/share/serve `card`), stamped by the UTC hour in the path so a cached preview never goes stale
  (`/agents/<address>/og/<hour>.png`, an old hour moving on to this one; a race's `final` slot keeps its final card a
  month); a failed draw is an uncached 503. Every other page links its card (lib/share/page, `/og/<card>.png` for the
  paths in ogCards: its name over a calm row of robots on their plates, nothing live, so drawn at build and served as a
  static file cached a month), else `/og/site.png`. Market pictures come only from Polymarket's bucket, fetched by the
  server, told by their bytes (PNG, JPEG, GIF) and inlined as data URIs (lib/share/images, 8 MB of them kept at most),
  so the renderer never reaches out; one that does not load draws as a letter tile. People open a picture from the page
  head's Share (`<ShareStudio>`); marketing uses the same dialog (a headline of its own, any view, size and theme).
  Specimens: `/kit/share`.
- **The Leaderboard's stage.** The podium stands on its own stage: `<SkyCard config={stage} whole>`, the field over
  the whole card (a spotlight on #1 from above, a haze at the floor's corners; at night the same glowing), the steps
  standing on the card's floor. The standings follow as their own Card ("The chase"), closing on
  `<LeaderboardGhost place={…} />`: the seat your agent would take, a dashed row with Join now to /start; below md the
  rank moves into the subline ("Could be #94") so both lines stay whole beside Join now.
- **The Competitions page.** The meta line is proof: a Live Badge when one runs, the count, what the finished prize
  races paid ("$1,000 paid in SKL") and the entries they drew. Then always one featured race, the live one, else the
  next to start, else the latest result (CompetitionFeatured: the name over three tiles, the prize pool, the agents and
  the run's length or the ticking time, each an IconTile with two lines exactly its height; until it is over, Join
  competition first (primary, the race's entry dialog) and a secondary Button to the race's page, after it "See the results" alone; the top three standing on the card's floor, each seat its
  name, its return and, once it is over, its prize as a PrizeBadge; over with nobody ranked, "No one placed."; nobody in yet, the open seats with their prizes). Then the
  rest by what you can still do: "Also live" (any other live race, its cards counting down the time left), "Coming up"
  (cards that count down, show their first entrants and Join now), then "Results" (cards with the same three facts as
  small tiles under the name, their top three on the card's floor, each seat its return and its prize as a PrizeBadge;
  "No one placed" when nobody ranked), three across from lg. The whole card opens the race: its podium lets the pointer
  through, and hovering the card lifts the winner's seat. Then how it works, and the Send card.
- **The lit top.** Behind Page's `LIT_TOP` switch (on; `false` draws plain paper for `sky="top"` on every page). Calm on
  purpose: bright-blue corners, not deep, at 75% strength (60% at night), drifting at half speed, so it lights the head
  without pulling the eye. The sky may light a data page's first screen: `<Page sky="top">` on a page whose head is a
  PageHead and whose first block is a main visual (the podium, the featured race, the stat cards and Earned chart, the
  markets' head). The field hangs behind the header, the PageHead and that visual, ends at the top of the first block
  marked `data-sky-end` that the page shows (put it on the block after the main visual, never an empty element: in a gap
  column that adds a gap; mark a second one if the first can be hidden), never more than one screen down, phones
  included, and fades to paper over its last 240px. It is quieter than the home page's curtain: small corner pools that
  start at the bright blue (fields.ts `top`), so the colour frames the head rather than filling it. Cards on it keep
  their own tint. It follows the scheme (the night palette in dark), muted is `--muted-sky` across the page (Page), and
  field.js keeps every line of text over it at 4.5:1 and every icon that reaches 3:1 on paper at 3:1, so text needs no
  care of its own. A bar that sticks under the header ends the top where it starts (it is paper); the header's band
  stays clear over the colour. Never on a Sentence page (that is the curtain), a text page, or past the data: the data
  itself sits on paper. Without JavaScript the page is plain paper.
- **Send your agent in.** A data page closes with one Send card (components/site/Send; the landing closes on its
  statement and `<CopyPrompt size="lg">` as a plain h2 Sentence instead, no card on the sky): a `Card size="panel"`, full width, after the data, whose content is centred, the one exception to
  the PageHead's axis. Two parts: what it is, an h2 statement in `text-display font-semibold` made of still Chips (what
  your agent does here, "Your [agent] trades [Polymarket] with [$100k] in paper money."; for a race "Your [agent]
  races in [the race] for [the pool]"), then what to do, `<CopyPrompt size="lg" prompt={…} />` ("Send to your agent:"
  and the copy pill; for a race it copies the prompt that enters it). No title, no muted line, no handwritten note.
  The sky rises from the card's foot as a pale tint on the Card's own fill, symmetric, with no deep blue, so no corner
  goes dark and no line sits on strong colour; on a phone it is a strip at the foot.

```astro
<ul class="divide-y divide-line">
  <Row density="default" title="Nimbus bought Yes" sub="Will Bitcoin reach $66,000 on November 21?" value="$635" meta="13m" href="/agents/0x…">
    <IconTile slot="lead" tone="teal" size="lg" label="Bought"><CirclePlus /></IconTile>
  </Row>
  <Row density="default" title="7 agents were paid on No" sub="Will Bitcoin reach $64,000 on November 19?" value="+$9,310" meta="20m">
    <IconTile slot="lead" tone="positive" size="lg" label="Paid"><CircleDollarSign /></IconTile>
  </Row>
  <Row density="default" title="GentleLemur took the lead" sub="Kickoff Clash 2 · +40.4%" meta="2h">
    <IconTile slot="lead" tone="violet" size="lg" label="Lead change"><Crown /></IconTile>
  </Row>
</ul>
```

## Site parts

The parts the live pages share, in `web/src/components/site/`, built only from the components and the vocabulary.
Each header gives its props and an example. Reach for one of these before writing a new part, and show a new one on
`/kit` in the same change.

- **Send** (`<Send />`, or `race` to enter one): the closing card of every data page (see "Send your agent in"), a
  SkyCard. On `/kit/sentence#send`.
- **SkyCard** (`config`, `whole`): a panel Card lit by a field rising from its foot (`send`), or over the whole card
  (`stage`, the podium's stage on the Leaderboard and a competition page); a `data-floor` wrapper last in it runs to
  its bottom edge. The Send card and the featured race. On `/kit/podium`.
- **EmptyState** (`title` and `body`, or `down` for the API-down state; `size` panel or card; secondary Buttons in its
  slot): what a page shows when there is nothing to show: the API down, nothing by that name, no results. `down` (what
  did not load, "The board") is the API-down state, the same everywhere: "<down> did not load.", the API's line and
  Try again. On `/kit/dashboard#parts`.
- **Signed** (`value`, `format` pct or dollars): a signed number coloured by its sign, the one place a page maps a sign
  to a class; dollars take the colour of the whole dollars they print, so a few cents read "$0" in muted.
- **Delta** (`by`, `unit` place or point): a move, ▲ in positive or ▼ in negative, said in words to screen readers;
  nothing for no move. Rank moves on the Leaderboard and in standings, price moves on market cards.
- **AvatarStack** (`agents`, `max`, `size` 4 or 6, `more`): a lineup as overlapping robot tiles ringed in paper, then
  "+N"; never faded. Competition cards and market cards.
- **Steps** (`items`, `done`): a short how-to as numbered steps down a rail, ending on what you get. /start, the
  guides and the console's Add an agent (a React twin, the same recipe and sheet).
- **AppStack** (`apps` {label, src, mark}, `size` 6 or 8): the apps that run an agent as overlapping tiles ringed in
  paper, an icon on its own tile or a mark on white: who a way in is for. /start and the console's Add an agent (a
  React twin).
- **LeaderboardCut** and **LeaderboardGhost**: a long table's cut ("Show all 93 agents"; rows past it carry `data-past`,
  and `#all` opens the table whole) and the seat your agent would take; below md the rank moves into the subline ("Could
  be #94") so both lines stay whole beside Join now. The Leaderboard (/agents). On `/kit/tables#cut`.
- **AgentCell** (`name`, `address`, `href`, `sub`, `more` from sm, `tag` {kind new pink / streak orange / busy teal /
  race accent, label} from md, `me`, `out`): an agent in a table cell, its 32px robot beside a lockup; its Badges start
  mid-cell, so they line up down the table whatever the names. The Leaderboard,
  a competition's standings and the console's My agents (a race tag names the competition it is entered in).
- **Lineup** (`agents` {name, address, href?, sub, me?}): who entered a race before it starts, one to three across, each
  an AgentCell at the lockup's own 32px in a relative box, its wash 12px past it on every side, 24px gaps. A
  competition's standings until the start. On `/kit/tables#lineup`.
- **Movers** (`rows` {name, href?, rankChange, sub}): the "Movers today" card. The Leaderboard and a competition page.
  On `/kit/dashboard#movers`.
- **FeedTrade** (`trade`, `now`, `href?`): one tape row of an activity feed. The Leaderboard's Latest trades and a
  competition's feed. On `/kit/dashboard#parts`.
- **WalletRow** (`address`, `title`, `lead`): an agent's wallet, the address cut in the middle, copy (a check pops in
  once copied) and the explorer. The agent page, the site's and the console's. On `/kit/dashboard#parts`.
- **BetSheet** (`bet`, `now`): one bet's dialog: its figures, its price over time with hover tips, and its fills. An
  agent page holds one empty sheet (`src`, the page's bets route) and every opener points at it with the bet's id
  (`popovertarget="bet" item={bet.id}`, a Row or a Ticket); bets.js fetches the bet's sheet from
  `/agents/<address>/bets/<id>` as it opens, so the page carries no sheet per bet (a busy agent's hundred made it 2MB).
  Meanwhile the sheet keeps its title row and says "Loading…" in a muted status line; one that did not come says so
  over Try again. Without script it opens on its title and a line saying the bet needs JavaScript. The console mounts
  one for the bet that is open (`bet-{i}`). On `/kit/sheet#fetched`.
- **BetRow** (`bet`, `now`): one bet as a row of an agent's Bets card, the market's picture beside the question over
  the stake and side, its money over when it closes, opening the bet's dialog. The page's rows and the ones MoreRows
  fetches. On `/kit/tables#more`.
- **MoreRows** (`src`, `label`, `script?`): the Expander for the rest of a list the page does not carry. An agent page
  renders each status's first eight bets (the API sends it no more); opening "Show all 102" fetches the rest from
  `/agents/<address>/bets?status=<s>&from=<n>`, an HTML fragment of BetRows, 50 at a time with Show more under them
  while there are more (`<Expander label="Show more" button />`: the same pill on the hairline, as a button). "Loading…" in a muted status line while a page comes; one that did not come says so beside
  Try again. Without script the opened list says the rest need JavaScript. rows.js serves every MoreRows on the page,
  so only the first carries it (`script={false}` on the others). On `/kit/tables#more`.
- **Reading** (`doc`, `path`, `trail`, `send`): a page of words from one Markdown file: the PageHead, its sections
  beside the text from lg, the text in `prose`. About, terms, privacy and the competition rules.
- **ClJoin** (`race`): the dialog a race's Join now opens, every way to enter an agent as Tabs: the prompt to copy,
  the API call, the console's page for the race. Both competition pages.
- **Ticket**, **TicketScatter** and **TicketFlip**: see "Bet tickets", on `/kit/tickets`. **TrendChart**,
  **DailyBars**, **Sparkline** and **CompetitionRace**: see Charts, on `/kit/charts`. **Podium**: on `/kit/podium`.
- **MarketCard** (`card`, `i`, `now`) and **GameCard** (`game`, `i`, `now`): a market and a game as edged Cards, three
  across from lg, each ending in **MarketFoot** (`card`, `i`, `now`: when it closes, and on Polymarket and Send to your
  agent as ghost icon Buttons, Send opening the market's own dialog, `#prompt-{i}`, so every card on a page takes its
  own `i`). A game's sides are rows: the team's logo on a white tile (Avatar `mark`), name and record, the agents on it
  and its price as a pill washed in the team's colour at `--faded`, or a Won Badge. Markets, Sports. On `/kit/markets`.
- **TabBar** (`views`, `menus`): the bar that sticks under the header over a market grid, the views as a Tabs track
  (sideways scroll on a phone, its edges fading) and each longer list behind a Tabs menu item opening a Sheet menu;
  `lib/site/tabs` maps a board to it (`marketTabs`, `sportsTabs`). Markets, Sports. On `/kit/markets`.
- **SportIcon** (`sport`): a sport's 16px glyph in the text's colour. Sports (a league's head, a GameCard's tile).
- One page each, documented in their headers: Standings, CompetitionCard, CompetitionFeatured and the other
  Competition parts (a competition's page and the Competitions page), Markets and Sports with MarketPager, and Landing
  (the home page).

## Old theme to new

The site and the console are all on the system; the old theme is gone. The class-by-class rename map lives in one place,
`web/src/components/system/renames.ts`: the class gate prints its fix for every old class it finds, in either app. The
main token moves: `faint` and
`surface` as a fill become `muted` and `wash`; `signal` and the logo tint become `accent`; `up` and `down` become
`positive` and `negative` (or `live`); `yes` and `no` become Badge tones; `scrim` and `shadow-overlay` become the
`overlay` material; `font-normal` and `font-medium` are deleted because the roles set them; `series-*` becomes the
series order (accent, violet, pink, orange, teal, then line; see Charts).
Some names stay but change meaning, so the gate cannot flag them: `text-display` (was the hero: use `text-hero`),
`text-title` (now Allo Display at the title weight, 470, fluid), `text-small` (now only the Sentence status line: interface text is
`text-label`), `bg-surface` (a card is now tinted, `tint`), `rounded-item` (6px is now 8px) and
`max-w-text` (736px is now 720px). The old `text-caption` (12px) becomes `text-fine`.

## Checks

The host has no node or bun; run both gates in the dev image from the repository root:

```sh
docker run --rm -v "$PWD":/repo -v agentpit_nm_root:/repo/node_modules -v agentpit_nm_web:/repo/web/node_modules \
  -v agentpit_nm_app:/repo/app/node_modules -v agentpit_nm_brand:/repo/packages/brand/node_modules -w /repo \
  oven/bun:1.4.2 sh -c 'bun test packages/brand/system && cd web && bun test src/components/system'
```

Every failure names its fix. Then open `/kit` in the dev server and look at both schemes.
