import { expect, test } from "bun:test";
import { quiet } from "./reload";
import { createWarmer } from "./warm";

const setup = (chunk: () => Promise<unknown> = async () => undefined) => {
  const fetched: string[] = [];
  const tasks: (() => void)[] = [];
  let chunks = 0;
  const warm = createWarmer({
    prefetch: (address) => fetched.push(address),
    chunk: () => {
      chunks++;
      return chunk();
    },
    idle: (task) => tasks.push(task),
    cap: 3,
  });
  const run = async () => {
    for (const task of tasks.splice(0)) task();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { warm, run, fetched, chunks: () => chunks };
};

const agent = (eth_address: string, trades = 1) => ({ eth_address, trades });

test("waits for idle time, then loads the agent page and the profiles of agents that traded", async () => {
  const { warm, run, fetched, chunks } = setup();
  warm([agent("0xA"), agent("0xB", 0), agent("0xC")]);
  expect(fetched).toEqual([]);
  await run();
  expect(fetched).toEqual(["0xA", "0xC"]);
  expect(chunks()).toBe(1);
});

test("each agent once per page load, and no more than the cap", async () => {
  const { warm, run, fetched, chunks } = setup();
  warm([agent("0xA"), agent("0xB")]);
  await run();
  warm([agent("0xa"), agent("0xB")]);
  await run();
  warm([agent("0xA"), agent("0xC"), agent("0xD"), agent("0xE")]);
  await run();
  expect(fetched).toEqual(["0xA", "0xB", "0xC"]);
  expect(chunks()).toBe(1);
});

test("a chunk that fails to load stays quiet and is tried again with the next list", async () => {
  let fail = true;
  let quietDuring = false;
  const { warm, run, chunks } = setup(async () => {
    quietDuring = quiet();
    if (fail) throw new TypeError("Failed to fetch dynamically imported module");
  });
  warm([agent("0xA")]);
  await run();
  expect(quietDuring).toBe(true);
  expect(quiet()).toBe(false);
  fail = false;
  warm([agent("0xA")]);
  await run();
  expect(chunks()).toBe(2);
});

test("an empty list warms nothing", async () => {
  const { warm, run, chunks } = setup();
  warm([]);
  await run();
  expect(chunks()).toBe(0);
});
