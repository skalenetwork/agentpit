import * as z from "zod/mini";
import { ApiError } from "./session";

/**
 * The shapes the console relies on, checked at the door so a change on the
 * server fails here, loudly and by name, instead of as a blank or a crash deep
 * in a page. Objects are loose: a field the server adds passes, and the
 * response is returned as it came, never trimmed to what is listed here.
 * Replace with the published contract (`packages/contract/`) when it lands.
 */
const text = z.string();
const num = z.number();
const maybe = <T extends z.core.SomeType>(schema: T) => z.nullable(schema);
const amount = z.string().check(z.regex(/^-?\d+$/));

const runner = z.looseObject({ slug: text, label: text });

export const me = z.looseObject({ user_id: text, email: maybe(text), created_at: num, show_owner: z.boolean(), owner_name: maybe(text) });

export const agents = z.array(
  z.looseObject({
    handle: maybe(text),
    eth_address: text,
    runner,
    equity: amount,
    earned: amount,
    return_pct: num,
    trades: num,
    markets: num,
    last_trade_at: maybe(num),
    place: maybe(num),
    place_change: maybe(num),
    trend: z.array(amount),
    competitions: z.array(text),
    next_top_up_at: num,
  }),
);

export const orders = z.array(z.looseObject({ id: text, title: text, side: z.enum(["BUY", "SELL"]), outcome: text, price: text, original_size: text }));

const raceHead = z.looseObject({ slug: text, title: text, startsAt: num, endsAt: num, phase: text, prizes: z.array(z.looseObject({})), line: text });

export const competitions = z.looseObject({ competitions: z.array(raceHead) });

const standing = z.looseObject({ address: text, name: text, earned: amount, behind: maybe(amount), bids: maybe(z.looseObject({ earned: amount })), bell: maybe(z.looseObject({ earned: amount })) });

export const raceEntries = z.looseObject({ entries: z.array(z.looseObject({ race: raceHead, standing, above: maybe(standing), below: maybe(standing) })) });

export const profile = z.looseObject({
  address: text,
  name: text,
  runner,
  money: z.looseObject({ capital: amount, deposited: amount, earned: amount, returnPct: num, trend: z.array(amount) }),
  bets: z.array(z.looseObject({ id: text, status: text, cost: amount, back: amount, value: amount, sellsFor: amount, pnl: amount, fills: z.array(z.looseObject({ dollars: amount })) })),
  betTotals: z.record(text, z.looseObject({ n: num, pnl: amount })),
  standing: z.looseObject({ rankedCount: num }),
});

export const session = z.looseObject({ access_token: text, refresh_token: maybe(text) });

/** The response unchanged when it has the shape `schema` describes; otherwise an `invalid` error naming where it differs. */
export const check = <T = unknown>(schema: z.core.$ZodType, what: string, data: unknown): T => {
  const result = z.safeParse(schema, data);
  if (result.success) return data as T;
  const where = result.error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
  console.error(`Unexpected ${what} response`, result.error.issues);
  throw new ApiError(0, `Unexpected ${what} response (${where})`, "invalid");
};
