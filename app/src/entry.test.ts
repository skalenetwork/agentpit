import { describe, expect, test } from "bun:test";
import { entryState } from "./entry";

const ada = { eth_address: "0xa", name: "Ada", competitions: [] as string[] };
const bo = { eth_address: "0xb", name: "Bo", competitions: ["jingle"] };
const prize = { slug: "jingle", prizes: [{ usd: 400, skl: 0 }] };

describe("entryState", () => {
  test("before the lock, entering a prize race moves the person's entry", () => {
    expect(entryState(ada, { ...prize, phase: "upcoming" }, [ada, bo])).toEqual({ entered: false, line: "Replaces Bo", action: "Enter" });
    expect(entryState(bo, { ...prize, phase: "upcoming" }, [ada, bo])).toEqual({ entered: true, line: undefined, action: "Leave" });
  });

  test("from the lock, an agent enters only while none of the person's is in", () => {
    expect(entryState(ada, { ...prize, phase: "live" }, [ada, bo])).toEqual({ entered: false, line: "Bo is entered", action: undefined });
    expect(entryState(ada, { ...prize, phase: "locked" }, [ada])).toEqual({ entered: false, line: undefined, action: "Enter" });
    expect(entryState(bo, { ...prize, phase: "live" }, [ada, bo])).toEqual({ entered: true, line: "Entered", action: undefined });
  });

  test("a practice race takes every agent", () => {
    expect(entryState(ada, { slug: "jingle", prizes: [], phase: "live" }, [ada, bo])).toEqual({ entered: false, line: undefined, action: "Enter" });
  });
});
