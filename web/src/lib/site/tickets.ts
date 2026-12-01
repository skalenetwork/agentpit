/**
 * The bet tickets: how the agents on AgentPit bet on the hottest markets, one position per ticket (one agent on one
 * outcome of a market, on one side), from the markets board's agents view (lib/api marketBoard({ tab: "agents" })).
 * Pure, no class names; loads under plain bun (the tests).
 */
import type { Bet, Board, Card, CardBet } from "@agentpit/brand/api";
import { cents } from "@agentpit/brand/format";

export interface Ticket {
  /** The market: its slug, its short title, its picture and category (for the fallback icon). */
  readonly slug: string;
  readonly market: string;
  readonly icon: string | null;
  readonly category: string | null;
  /** The agent holding it. */
  readonly agent: string;
  readonly name: string;
  /** The side as a badge (Yes or No), when the headline is an outcome; null when the headline is the side itself. */
  readonly side: "Yes" | "No" | null;
  /** The headline: the outcome backed ("↓ 56,000", "Chelsea"), or the side when the market is one question ("Yes"). */
  readonly head: string;
  /** A window market's direction, drawn as an arrow before the headline. */
  readonly lean: "up" | "down" | null;
  /** What went in, at what average price ("94¢"), what it is worth and the profit or loss on it. */
  readonly stake: number;
  readonly avg: string;
  readonly value: number;
  readonly pnl: number;
  /** When the agent last traded it (its newest bet's time, Unix seconds), or null when the board does not say. */
  readonly at: number | null;
}

/**
 * How long ago a ticket was traded, at a glance: "just now", "1 min ago", "15 min ago", "2 hr ago", "3 days ago". The
 * ticket's corner reads as words, so it is spelled out; a feed row's meta is the short age (lib/site/figures, age).
 */
export const tradedAgo = (at: number | null, now: number): string => {
  if (at === null) return "";
  const s = Math.max(0, now - at);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} hr ago`;
  const d = Math.floor(s / 86_400);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
};

/**
 * A market's title without its trailing question mark or parenthetical ("Bitcoin price on November 27"); one inside it
 * stays ("Will NVIDIA (NVDA) finish week of November 2 above $210").
 */
export const shortTitle = (title: string) => title.replace(/\?$/, "").replace(/\s*\([^()]*\)$/, "").replace(/\?$/, "");

/** A templated event title's blank ("Bitcoin above ___ on November 25?", "Government shutdown by...?"). */
const BLANK = /_{3}|\.\.\.|…/;
/** A price in a market's title: "$60,000", "$1,700", "$65", "$2.5B". */
const PRICE = /\$\d[\d,]*(?:\.\d+)?[kKmMbB]?/g;

/**
 * The name a bet's market goes by: its event's title, which is the shorter ("Bitcoin above ___ on November 25?" over
 * "Will the price of Bitcoin be above $60,000 on November 25?"). A templated event title leaves the market's detail
 * blank: a blank that stands for one price is filled from the market's own title ("Bitcoin above $60,000 on November
 * 25?"); any other blank ("by...?", a date, a range of prices) gives way to the market's title, which is whole.
 */
export const marketName = ({ eventTitle, title }: Pick<Bet, "eventTitle" | "title">): string => {
  if (eventTitle === null) return title;
  if (!BLANK.test(eventTitle)) return eventTitle;
  const prices = title.match(PRICE) ?? [];
  const [price] = prices;
  return eventTitle.includes("___") && prices.length === 1 && price && !eventTitle.includes(price) ? eventTitle.replace(/\s*_{3,}/, ` ${price}`) : title;
};

/** A position on the board: one agent, one outcome (its row on the card) and one side. */
const position = (b: CardBet) => `${b.agent} ${b.row} ${b.side}`;

/**
 * One agent's position on one outcome of a card, read as a ticket. The first bet names the agent, the outcome and the
 * side; only the bets on that outcome and side are summed, so the stake, the worth and the profit or loss are the ones
 * of the outcome the ticket states. The average price is the shares' (the stake over the shares it bought).
 */
export const ticketOf = (card: Card, bets: readonly CardBet[]): Ticket | null => {
  const [bet] = bets;
  if (!bet) return null;
  const own = bets.filter((b) => position(b) === position(bet));
  const sum = (of: (b: CardBet) => number) => own.reduce((total, b) => total + of(b), 0);
  const stake = sum((b) => b.value - b.pnl);
  const shares = sum((b) => (b.avgPrice > 0 ? (b.value - b.pnl) / b.avgPrice : 0));
  const yesNo = bet.side === "Yes" || bet.side === "No" ? bet.side : null;
  // Polymarket names a grouped outcome after its event ("Draw (Germany vs. Netherlands)"): the headline drops it.
  const outcome = (card.outcomes[bet.row]?.label ?? bet.side).replace(` (${card.title})`, "");
  // One question (binary): the side is the headline. Many outcomes: the outcome is, and the side its badge. A team or
  // a direction: the side itself.
  const head = card.kind === "binary" ? bet.side : yesNo ? outcome : bet.side;
  return {
    slug: card.slug,
    market: shortTitle(card.title),
    icon: card.icon,
    category: card.category,
    agent: bet.agent,
    name: bet.name,
    side: card.kind === "binary" ? null : yesNo,
    head,
    lean: card.kind === "window" ? (bet.side === "Up" ? "up" : "down") : null,
    stake,
    avg: cents(own.length > 1 && shares > 0 ? stake / shares : bet.avgPrice),
    value: sum((b) => b.value),
    pnl: sum((b) => b.pnl),
    at: own.reduce<number | null>((t, b) => (b.at !== null && (t === null || b.at > t) ? b.at : t), null),
  };
};

/** A card's positions as tickets, the biggest first. */
export const positions = (card: Card): readonly Ticket[] =>
  [...Map.groupBy(card.bets, position).values()]
    .map((bets) => ticketOf(card, bets))
    .filter((t): t is Ticket => t !== null)
    .sort((a, b) => b.value - a.value);

/**
 * One of an agent's own bets (its profile's) as a ticket (the agent page's Best bet and Worst bet): the market by its
 * short name (marketName), the outcome backed as the headline (a direction as an arrow), what went in at the average
 * price, what it is worth (or what came back once closed) and the profit or loss; the time is when it closed, else its
 * last fill.
 */
export const ticketOfBet = (bet: Bet, agent: { readonly address: string; readonly name: string }): Ticket => {
  const lean = bet.outcome === "Up" ? "up" : bet.outcome === "Down" ? "down" : null;
  const last = bet.fills.reduce<number | null>((t, f) => (t === null || f.at > t ? f.at : t), null);
  return {
    slug: bet.id,
    market: shortTitle(marketName(bet)),
    icon: bet.icon,
    category: bet.category,
    agent: agent.address,
    name: agent.name,
    side: null,
    head: bet.outcome,
    lean,
    stake: bet.cost,
    avg: cents(bet.entry),
    value: bet.status === "open" ? bet.value : bet.back,
    pnl: bet.pnl,
    at: bet.closedAt ?? last ?? bet.openedAt,
  };
};

/**
 * The tickets worth showing, most at stake first: one per market (its biggest position whose agent still has room), a
 * varied set (at most `perCategory` markets of one category and `perAgent` tickets of one agent), at most `max`, the
 * markets taken in the board's order.
 */
export const tickets = (board: Board | null | undefined, { max = 12, perCategory = 3, perAgent = 2 } = {}): readonly Ticket[] => {
  if (!board) return [];
  const seen = new Map<string, number>();
  const room = (key: string, cap: number) => (seen.get(key) ?? 0) < cap;
  const take = (key: string) => seen.set(key, (seen.get(key) ?? 0) + 1);
  const out: Ticket[] = [];
  for (const card of board.cards) {
    if (out.length >= max) break;
    const ticket = positions(card).find((t) => room(`agent ${t.agent}`, perAgent));
    if (!ticket || !room(`category ${card.category}`, perCategory)) continue;
    take(`agent ${ticket.agent}`);
    take(`category ${card.category}`);
    out.push(ticket);
  }
  return out.sort((a, b) => b.value - a.value);
};
