import { expect, test } from "bun:test";
import { room } from "./room";

test("the hidden copy keeps every word as data-room and no text", () => {
  const html = `<span class="line">Your <span class="phrase"><button type="button"><span class="raised"></span><span class="text">Claude</span></button></span></span> <span>vs. "it"</span>`;
  const out = room(html);
  expect(out.replace(/<[^>]*>/g, "").trim()).toBe("");
  expect([...out.matchAll(/data-room="([^"]*)"/g)].map((m) => m[1])).toEqual(["Your ", "Claude", "vs. &quot;it&quot;"]);
});
