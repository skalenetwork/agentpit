import { afterAll, afterEach, expect, mock, test } from "bun:test";

// A link preview is the API's card passed through (lib/share/serve, card): the routes' own work is which card they ask
// for, which slot they serve, and that only a card is cached. content/site reads astro:env and render.ts imports
// WebAssembly, neither of which the test runner loads, so both are stood in for.
const API = "https://api.agentpit.test";
mock.module("../content/site", () => ({ site: { api: API } }));
mock.module("./share/render", () => ({ toSvg: () => Promise.resolve("<svg/>") }));

const asked: string[] = [];
let answer: (url: string) => Response | Promise<Response> = () => new Response("png", { headers: { "content-type": "image/png" } });
const real = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request) => {
  asked.push(String(input));
  return answer(String(input));
}) as typeof fetch;
afterAll(() => {
  globalThis.fetch = real;
});

const race = await import("../pages/competitions/[slug]/og/[slot].png.ts");
const agent = await import("../pages/agents/[address]/og/[hour].png.ts");
const ADDRESS = "0x17b3BA57D870FD6f90a5a3594EBa44d3B1118A35";

const hour = () => new Date().toISOString().slice(0, 13);
// What the route last told the cache: false (nothing kept) or how long to keep it.
let cached: unknown;
const context = (params: Record<string, string>) => ({ params, cache: { set: (o: unknown) => (cached = o) }, url: new URL("https://agentpit.test/") }) as never;
const slot = (name: string) => race.GET(context({ slug: "october-test", slot: name })) as Promise<Response>;
const stamp = (name: string) => agent.GET(context({ address: ADDRESS, hour: name })) as Promise<Response>;

afterEach(() => {
  asked.length = 0;
  cached = undefined;
  answer = () => new Response("png", { headers: { "content-type": "image/png" } });
});

test("an old hour moves to the current one, asking the API nothing", async () => {
  const moved = await slot("2026-10-01T00");
  expect([moved.status, moved.headers.get("location"), cached, asked]).toEqual([302, `/competitions/october-test/og/${hour()}.png`, false, []]);
  const old = await stamp("2026-10-01T00");
  expect([old.status, old.headers.get("location"), asked]).toEqual([302, `/agents/${ADDRESS}/og/${hour()}.png`, []]);
});

test("the current hour is the API's card, kept a day", async () => {
  const card = await slot(hour());
  expect([card.status, card.headers.get("content-type"), await card.text(), cached]).toEqual([200, "image/png", "png", { maxAge: 86_400 }]);
  const own = await stamp(hour());
  expect([own.status, cached]).toEqual([200, { maxAge: 86_400 }]);
  expect(asked).toEqual([`${API}/competitions/october-test/card.png`, `${API}/agents/${ADDRESS}/card.png`]);
});

test("the final slot is the final card, kept a month, and moves to the hour while the race is not final", async () => {
  const card = await slot("final");
  expect([card.status, cached, asked]).toEqual([200, { maxAge: 2_592_000 }, [`${API}/competitions/october-test/card.png?final=1`]]);
  answer = () => new Response(null, { status: 404 });
  const early = await slot("final");
  expect([early.status, early.headers.get("location"), cached]).toEqual([302, `/competitions/october-test/og/${hour()}.png`, false]);
});

test("a card the API could not draw is a 503 nothing keeps, and one it does not know a 404", async () => {
  for (const fail of [() => new Response(null, { status: 503, headers: { "retry-after": "1" } }), () => Promise.reject(new Error("down"))]) {
    answer = fail;
    const busy = await stamp(hour());
    expect([busy.status, busy.headers.get("cache-control"), cached]).toEqual([503, "no-store", false]);
  }
  answer = () => new Response(null, { status: 404 });
  const unknown = await stamp(hour());
  expect([unknown.status, cached]).toEqual([404, false]);
});
