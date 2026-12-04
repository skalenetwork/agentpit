import { describe, expect, test } from "bun:test";
import { SERIES, seriesTones, span } from "./series";

const a = (address: string) => ({ address });

describe("seriesTones", () => {
  test("#1 is accent; the rest drawn take the palette by address, not by place", () => {
    const tones = seriesTones([a("0xD"), a("0xB"), a("0xE"), a("0xA"), a("0xC"), a("0xF")]);
    expect([...tones.entries()].toSorted()).toEqual([
      ["0xa", "violet"],
      ["0xb", "pink"],
      ["0xc", "orange"],
      ["0xd", "accent"],
      ["0xe", "teal"],
    ]);
    expect(tones.has("0xf")).toBe(false);
  });

  test("a reshuffle below #1 keeps every colour", () => {
    const before = seriesTones([a("0xD"), a("0xB"), a("0xE"), a("0xA"), a("0xC")]);
    const after = seriesTones([a("0xD"), a("0xC"), a("0xA"), a("0xE"), a("0xB")]);
    expect([...after.entries()].toSorted()).toEqual([...before.entries()].toSorted());
  });

  test("a lead change between neighbours in address order swaps only the two", () => {
    const before = seriesTones([a("0xB"), a("0xC"), a("0xA"), a("0xD"), a("0xE")]);
    const after = seriesTones([a("0xC"), a("0xB"), a("0xA"), a("0xD"), a("0xE")]);
    expect(after.get("0xc")).toBe("accent");
    expect(after.get("0xb")).toBe(before.get("0xc"));
    for (const k of ["0xa", "0xd", "0xe"]) expect(after.get(k)).toBe(before.get(k));
  });

  test("fewer lanes, and none", () => {
    expect([...seriesTones([a("0x2"), a("0x1"), a("0x3")], 2).values()]).toEqual(["accent", "violet"]);
    expect(seriesTones([]).size).toBe(0);
    expect(SERIES.length).toBe(5);
  });
});

describe("headline words", () => {
  test("time left at a glance: days from two days, then hours, then minutes", () => {
    const HOUR = 3_600;
    expect(span(9 * 24 * HOUR + 100)).toBe("9 days");
    expect(span(48 * HOUR)).toBe("2 days");
    expect(span(36 * HOUR)).toBe("36 hours");
    expect(span(5 * HOUR + 59)).toBe("5 hours");
    expect(span(HOUR)).toBe("1 hour");
    expect(span(30)).toBe("1 minute");
    expect(span(-5)).toBe("1 minute");
  });
});
