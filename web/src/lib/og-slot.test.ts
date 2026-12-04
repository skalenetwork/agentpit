import { afterEach, expect, mock, test } from "bun:test";

// The drawing runs WebAssembly the test runner does not load, so the race's image is stood in for: the route's own
// work is which slot it serves, and asking for the final card only as final.
let final = true;
const drawn: { slot: string; onlyFinal: boolean }[] = [];
mock.module("./share/races", () => ({
  raceImage: (context: { params: { slot: string } }, _kind: string, _query: URLSearchParams, unlessFinal?: () => Response) => {
    drawn.push({ slot: context.params.slot, onlyFinal: Boolean(unlessFinal) });
    return Promise.resolve(unlessFinal && !final ? unlessFinal() : new Response("png", { headers: { "content-type": "image/png" } }));
  },
}));
const { GET } = await import("../pages/competitions/[slug]/og/[slot].png.ts");

const hour = () => new Date().toISOString().slice(0, 13);
const slot = (name: string) => GET({ params: { slug: "october-test", slot: name }, url: new URL("https://agentpit.test/") } as never) as Promise<Response>;

afterEach(() => {
  drawn.length = 0;
  final = true;
});

test("an old hour moves to the current one, drawing nothing", async () => {
  const moved = await slot("2026-10-01T00");
  expect([moved.status, moved.headers.get("location"), drawn.length]).toEqual([302, `/competitions/october-test/og/${hour()}.png`, 0]);
});

test("the current hour is drawn", async () => {
  const card = await slot(hour());
  expect([card.status, drawn]).toEqual([200, [{ slot: hour(), onlyFinal: false }]]);
});

test("the final slot draws the final card, and moves to the hour while the race is not final", async () => {
  const card = await slot("final");
  expect([card.status, drawn.at(-1)]).toEqual([200, { slot: "final", onlyFinal: true }]);
  final = false;
  const early = await slot("final");
  expect([early.status, early.headers.get("location")]).toEqual([302, `/competitions/october-test/og/${hour()}.png`]);
});
