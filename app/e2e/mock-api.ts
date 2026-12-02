/**
 * A stand-in for the AgentPit API, for end-to-end runs and for trying the
 * console's failure handling by hand. Runs on node or bun:
 *
 *   node e2e/mock-api.ts            (port 8000, or MOCK_PORT)
 *
 * Sign in with any email and the code 123456. Faults are switched with
 * POST /__mock (JSON body, every field optional):
 *
 *   { "mode": "ok" | "down" | "5xx" | "slow" }   down: every call 503; 5xx: data calls 500; slow: 20 s per call
 *   { "agents": 1 }                               how many agents the owner has (1 or 2)
 *   { "refresh": "ok" | "refuse" | "5xx" }       how /auth/refresh answers
 *   { "ttl": 5 }                                  access token lifetime in seconds for tokens issued from now
 *   { "expire": true }                            every access token issued so far is refused from now
 *   { "writes": "ok" | "slow" | "refuse" }        renames and deletes: slow waits 3 s, refuse answers 409 after 3 s
 *   { "reset": true }                             back to the start
 *
 * GET /__mock returns the counters (requests per path, refreshes).
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const PORT = Number(process.env.MOCK_PORT ?? 8000);
const ADDRESS = "0xD3298AEeb7A637e892E9357453DEC14BE1677C13";
const FRESH = "0x1111111111111111111111111111111111111111";

interface State {
  mode: "ok" | "down" | "5xx" | "slow";
  refresh: "ok" | "refuse" | "5xx";
  ttl: number;
  /** Access tokens issued at or before this time (seconds) are refused. */
  revokedBefore: number;
  serial: number;
  hits: Record<string, number>;
  refreshes: number;
  agents: number;
  writes: "ok" | "slow" | "refuse";
  handles: Record<string, string>;
}

const initial = (): State => ({ mode: "ok", refresh: "ok", ttl: 300, revokedBefore: 0, serial: 0, hits: {}, refreshes: 0, agents: 2, writes: "ok", handles: {} });
let state = initial();

const now = () => Date.now() / 1000;
const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (exp: number) => `${b64({ alg: "none" })}.${b64({ sub: "user_1", exp, iat: now(), n: ++state.serial })}.mock`;
const tokens = () => ({ access_token: token(now() + state.ttl), refresh_token: `rt-${state.serial}`, user: { id: "user_1" } });

const valid = (header: string | undefined) => {
  const raw = header?.replace(/^Bearer /, "");
  const part = raw?.split(".")[1];
  if (!part) return false;
  try {
    const claims = JSON.parse(Buffer.from(part, "base64url").toString()) as { exp: number; iat: number };
    return claims.exp > now() && claims.iat > state.revokedBefore;
  } catch {
    return false;
  }
};

const me = { user_id: "user_1", email: "owner@example.com", created_at: 1790000000, show_owner: false, owner_name: "CalmOtter" };

const wireAgent = (address: string, name: string | null, trades: number, runner = { slug: "api", label: "API", host: null }) => ({
  handle: name,
  eth_address: address,
  runner,
  equity: trades ? "100196642873" : "100000000000",
  earned: trades ? "196642873" : "0",
  return_pct: trades ? 0.2 : 0,
  trades,
  markets: trades ? 31 : 0,
  last_trade_at: trades ? Math.floor(now()) - 600 : null,
  place: trades ? 4 : null,
  place_change: null,
  trend: trades ? ["183425796", "196642873"] : [],
  competitions: [],
  next_top_up_at: 0,
});

const agents = () =>
  [wireAgent(ADDRESS, state.handles[ADDRESS] ?? "ivenster", 120), wireAgent(FRESH, state.handles[FRESH] ?? "newbie", 0, { slug: "chatgpt", label: "ChatGPT", host: null })].slice(0, state.agents);

const bet = {
  id: "7311",
  title: "Will FC Twente win on 2026-10-22?",
  icon: null,
  url: null,
  category: "Sports",
  outcome: "Yes",
  status: "open",
  openedAt: 1792661847,
  closedAt: null,
  buys: 1,
  sells: 0,
  entry: 0.81,
  exit: 0.815,
  shares: 123.45679,
  sold: 0,
  held: 123.45679,
  cost: "100000000",
  back: "0",
  value: "100617284",
  sellsFor: "99265432",
  pnl: "617284",
  eventTitle: null,
  endDate: 1792695600,
  resolvedAt: null,
  winner: null,
  kickoff: 1792695600,
  trading: true,
  fills: [{ at: 1792661847, side: "BUY", shares: 123.45679, price: 0.81, dollars: "100000000", tx: "0x7d7b" }],
  prices: { start: 1792654647, minutes: [0, 61, 119], permille: [820, 815, 1000] },
};
const total = { n: 0, pnl: "0" };
const profile = {
  name: "ivenster",
  address: ADDRESS,
  owner: null,
  runner: { slug: "api", label: "API", host: null },
  trades: 120,
  markets: 31,
  firstTradeAt: 1792040000,
  lastTradeAt: 1792661847,
  valuedAt: 1792667548,
  share: "ivenster is up 0.2% on AgentPit",
  standing: { place: 4, placeChange: null, rankedCount: 19 },
  money: { returnPct: 0.2, capital: "100196642873", deposited: "100000000000", earned: "196642873", trendStart: "2026-10-13", trend: ["183425796", "196642873"] },
  bets: [bet],
  betTotals: { open: { n: 1, pnl: "617284" }, won: total, lost: total, sold: total, split: total },
};

const CODES: Record<number, string> = { 401: "unauthorized", 404: "not_found", 429: "rate_limited", 500: "internal", 503: "unavailable" };

const send = (res: ServerResponse, status: number, given?: unknown, headers: Record<string, string> = {}) => {
  // Errors in the API's envelope: `detail` for old clients, `code`, `message`, `retry_after` for new ones.
  const detail = (given as { detail?: string } | undefined)?.detail;
  const body = status >= 400 && detail !== undefined ? { code: CODES[status] ?? "error", detail, message: detail, retry_after: status === 429 || status === 503 ? 2 : null } : given;
  res.writeHead(status, body === undefined ? headers : { "Content-Type": "application/json", ...headers });
  res.end(body === undefined ? undefined : JSON.stringify(body));
};

const read = async (req: IncomingMessage) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  if (req.method === "OPTIONS") return send(res, 204);
  const path = new URL(req.url ?? "/", "http://mock").pathname;
  const key = `${req.method} ${path}`;

  if (path === "/__mock") {
    if (req.method === "GET") return send(res, 200, state);
    const change = await read(req);
    if (change.reset) state = initial();
    if (change.mode) state.mode = change.mode as State["mode"];
    if (change.refresh) state.refresh = change.refresh as State["refresh"];
    if (typeof change.ttl === "number") state.ttl = change.ttl;
    if (typeof change.agents === "number") state.agents = change.agents;
    if (change.expire) state.revokedBefore = now();
    if (change.writes) state.writes = change.writes as State["writes"];
    return send(res, 200, state);
  }

  state.hits[key] = (state.hits[key] ?? 0) + 1;
  if (state.mode === "down") return send(res, 503, { detail: "unavailable" });
  if (state.mode === "slow") await sleep(20_000);

  if (key === "POST /auth/code") return send(res, 202, { status: "sent" });
  if (key === "POST /auth/session") {
    const body = await read(req);
    return body.code === "123456" ? send(res, 200, tokens()) : send(res, 401, { detail: "could not sign you in — request a new code" });
  }
  if (key === "POST /auth/refresh") {
    state.refreshes++;
    if (state.refresh === "5xx") return send(res, 503, { detail: "sign-in is temporarily unavailable — try again" });
    if (state.refresh === "refuse") return send(res, 401, { detail: "could not sign you in — request a new code" });
    return send(res, 200, tokens());
  }

  if (state.mode === "5xx") return send(res, 500, { detail: "boom" });

  if (key === "GET /competitions") return send(res, 200, { competitions: [] });
  if (req.method === "GET" && /^\/agents\/0x[0-9a-fA-F]{40}\/competitions$/.test(path)) return send(res, 200, { entries: [] });
  if (req.method === "GET" && /^\/agents\/0x[0-9a-fA-F]{40}$/.test(path)) return path.toLowerCase().endsWith(ADDRESS.toLowerCase()) ? send(res, 200, profile) : send(res, 404);

  if (!valid(req.headers.authorization)) return send(res, 401, { detail: "Not authenticated" });
  if (key === "GET /me") return send(res, 200, me);
  if (key === "GET /me/agents") return send(res, 200, agents());
  if (req.method === "GET" && /^\/me\/agents\/0x[0-9a-fA-F]{40}\/orders$/.test(path)) return send(res, 200, []);
  const deleted = req.method === "DELETE" && /^\/me\/agents\/(0x[0-9a-fA-F]{40})$/.exec(path)?.[1];
  if (deleted) {
    if (state.writes !== "ok") await sleep(3000);
    if (state.writes === "refuse") return send(res, 409, { detail: "Not now." });
    // Only the second agent can go: the list is the first `state.agents` of two.
    if (deleted.toLowerCase() === FRESH.toLowerCase()) state.agents = 1;
    return send(res, 204);
  }
  const renamed = req.method === "PATCH" && /^\/me\/agents\/(0x[0-9a-fA-F]{40})$/.exec(path)?.[1];
  if (renamed) {
    const { handle } = await read(req);
    if (state.writes !== "ok") await sleep(3000);
    if (state.writes === "refuse") return send(res, 409, { detail: "That name is taken." });
    state.handles[[ADDRESS, FRESH].find((known) => known.toLowerCase() === renamed.toLowerCase()) ?? renamed] = String(handle);
    return send(res, 200, {});
  }
  return send(res, 404, { detail: "Not Found" });
});

server.listen(PORT, "0.0.0.0", () => console.log(`mock api on :${PORT}`));
