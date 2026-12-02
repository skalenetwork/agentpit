import { expect, test } from "bun:test";
import { entered, minted, removed, renamed, toppedUp } from "./optimistic";

const agent = (eth_address: string, competitions: readonly string[] = [], equity = 90_000) => ({ eth_address, name: eth_address, equity, competitions });
const list = [agent("0xA", ["spring"]), agent("0xB")];

test("a rename shows at once, matching the address in any case", () => {
  expect(renamed(list, "0xa", "Scout")?.map(({ name }) => name)).toEqual(["Scout", "0xB"]);
});

test("a change to an agent not listed yet, or a list not loaded, changes nothing", () => {
  expect(renamed(list, "0xC", "Scout")).toEqual(list);
  expect(renamed(undefined, "0xA", "Scout")).toBeUndefined();
});

test("a deleted agent leaves the list", () => {
  expect(removed(list, "0xA")?.map(({ eth_address }) => eth_address)).toEqual(["0xB"]);
});

test("a top-up brings equity back to the grant, never down, then to what the server added", () => {
  expect(toppedUp([agent("0xA", [], 40_000), agent("0xB", [], 120_000)], "0xA", 100_000)?.map(({ equity }) => equity)).toEqual([100_000, 120_000]);
  expect(toppedUp([agent("0xB", [], 120_000)], "0xB", 100_000)?.[0]?.equity).toBe(120_000);
  expect(minted([agent("0xA", [], 100_000)], "0xA", 40_000, 59_000)?.[0]?.equity).toBe(99_000);
});

test("entering and leaving a competition", () => {
  expect(entered(list, "0xB", "summer", true, false)?.map(({ competitions }) => competitions)).toEqual([["spring"], ["summer"]]);
  expect(entered(list, "0xA", "spring", false, false)?.map(({ competitions }) => competitions)).toEqual([[], []]);
  // Entering twice does not list it twice.
  expect(entered(list, "0xA", "spring", true, false)?.[0]?.competitions).toEqual(["spring"]);
});

test("entering a prize competition takes the person's other agent out of it", () => {
  expect(entered(list, "0xB", "spring", true, true)?.map(({ competitions }) => competitions)).toEqual([[], ["spring"]]);
  expect(entered(list, "0xB", "spring", true, false)?.map(({ competitions }) => competitions)).toEqual([["spring"], ["spring"]]);
});
