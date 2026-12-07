import * as z from "zod/mini";
import { ApiError } from "./session";

/**
 * The shapes the console relies on, checked at the door.
 *
 * Two kinds of field:
 * - `core`: what a screen cannot exist without (the list itself, an agent's
 *   address, a competition's slug). A mismatch here fails the screen, by name,
 *   with an `invalid` error and a reload button.
 * - everything else is `soft`: a mismatch there (a new type, a null) is
 *   replaced by a neutral value, reported to the console once, and the screen
 *   renders with what it has. One odd field must not blank `/me/agents` for
 *   everyone.
 *
 * Objects are loose: fields the server adds pass through untouched. The one
 * exception is `me`, which keeps only its own fields: it is saved to
 * localStorage (`persist.ts`), and the server's account reply carries fields
 * the console must never store (`api_key`).
 * Checked against `packages/contract/fixtures` (see `data.test.ts`).
 */

let mismatches: string[] | null = null;

/** `schema`, or `fallback` (recorded under `name`) when the value does not fit it. */
const soft = <T extends z.core.SomeType>(name: string, schema: T, fallback: z.output<T>) =>
  z.catch(schema, (ctx) => {
    mismatches?.push(`${name}: ${ctx.issues.map((issue) => issue.message).join(", ")}`);
    return fallback;
  });

const text = z.string();
const num = z.number();
const amount = z.string().check(z.regex(/^-?\d+$/));
const nullable = <T extends z.core.SomeType>(schema: T) => z.nullable(schema);

const softText = (name: string) => soft(name, text, "");
const softNum = (name: string) => soft(name, num, 0);
const softAmount = (name: string) => soft(name, amount, "0");
const softMaybe = <T extends z.core.SomeType>(name: string, schema: T) => soft(name, z.nullable(schema), null);
const softList = <T extends z.core.SomeType>(name: string, schema: T) => soft(name, z.array(schema), []);
const runner = (name: string) => soft(name, z.looseObject({ slug: text, label: text, host: z.optional(nullable(text)) }), { slug: "unknown", label: "Agent", host: null });

// Not loose: a plain object drops every key outside this shape.
export const me = z.object({
  user_id: text,
  email: softMaybe("me.email", text),
  created_at: softNum("me.created_at"),
  show_owner: soft("me.show_owner", z.boolean(), false),
  owner_name: softMaybe("me.owner_name", text),
});

export const agents = z.array(
  z.looseObject({
    eth_address: text,
    handle: softMaybe("agent.handle", text),
    runner: runner("agent.runner"),
    equity: softAmount("agent.equity"),
    earned: softAmount("agent.earned"),
    return_pct: softNum("agent.return_pct"),
    trades: softNum("agent.trades"),
    markets: softNum("agent.markets"),
    last_trade_at: softMaybe("agent.last_trade_at", num),
    place: softMaybe("agent.place", num),
    place_change: softMaybe("agent.place_change", num),
    trend: softList("agent.trend", amount),
    competitions: softList("agent.competitions", text),
    next_top_up_at: softNum("agent.next_top_up_at"),
  }),
);

export const orders = z.array(
  z.looseObject({
    id: text,
    title: softText("order.title"),
    side: softText("order.side"),
    outcome: softText("order.outcome"),
    price: softText("order.price"),
    original_size: softText("order.original_size"),
  }),
);

const raceHead = z.looseObject({
  slug: text,
  title: softText("competition.title"),
  startsAt: softNum("competition.startsAt"),
  endsAt: softNum("competition.endsAt"),
  phase: soft("competition.phase", text, "ended"),
  prizes: softList("competition.prizes", z.looseObject({})),
  line: softText("competition.line"),
});

export const competitions = z.looseObject({ competitions: z.array(raceHead) });

const score = z.looseObject({ earned: amount });
const standing = z.looseObject({
  address: text,
  name: softText("standing.name"),
  earned: softAmount("standing.earned"),
  behind: softMaybe("standing.behind", amount),
  bids: softMaybe("standing.bids", score),
  bell: softMaybe("standing.bell", score),
});

export const raceEntries = z.looseObject({
  entries: z.array(z.looseObject({ race: raceHead, standing, above: softMaybe("entry.above", standing), below: softMaybe("entry.below", standing) })),
});

const total = { n: 0, pnl: "0" };
const bet = z.looseObject({
  id: text,
  status: softText("bet.status"),
  cost: softAmount("bet.cost"),
  back: softAmount("bet.back"),
  value: softAmount("bet.value"),
  sellsFor: softAmount("bet.sellsFor"),
  pnl: softAmount("bet.pnl"),
  fills: softList("bet.fills", z.looseObject({ dollars: amount })),
});

export const profile = z.looseObject({
  address: text,
  name: softText("profile.name"),
  runner: runner("profile.runner"),
  money: z.looseObject({
    capital: softAmount("profile.money.capital"),
    deposited: softAmount("profile.money.deposited"),
    earned: softAmount("profile.money.earned"),
    returnPct: softNum("profile.money.returnPct"),
    trend: softList("profile.money.trend", amount),
  }),
  bets: z.array(bet),
  betTotals: soft("profile.betTotals", z.record(text, z.looseObject({ n: num, pnl: amount })), { open: total, won: total, lost: total, sold: total, split: total }),
  standing: soft("profile.standing", z.looseObject({ rankedCount: num }), { place: null, placeChange: null, rankedCount: 0 }),
});

/** Called with what did not fit, once per response that had any. */
export let report = (what: string, fields: readonly string[]) => console.warn(`Unexpected fields in the ${what} response; showing defaults for them:`, fields);
export const onMismatch = (handler: typeof report) => {
  report = handler;
};

/**
 * The response with its soft fields made safe, extra fields kept (except where
 * the schema drops them, as `me` does). Fails with an `invalid` error naming
 * where, only when a core field does not fit.
 */
export const check = <T = unknown>(schema: z.core.$ZodType, what: string, data: unknown): T => {
  mismatches = [];
  try {
    const result = z.safeParse(schema, data);
    if (mismatches.length) report(what, [...new Set(mismatches)]);
    if (result.success) return result.data as T;
    const where = result.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    console.error(`Unexpected ${what} response`, result.error.issues);
    throw new ApiError(0, `Unexpected ${what} response (${where})`, "invalid");
  } finally {
    mismatches = null;
  }
};
