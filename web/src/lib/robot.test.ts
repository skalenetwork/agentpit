import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { person, robot, unmasked } from "./robot";

const digest = (address: string) => createHash("sha256").update(robot(address) ?? "").digest("hex");

test("an address always draws the same robot", () => {
  expect(digest("0x998B308bE3F0374bdeE3Ac0Be90198F4bB052958")).toBe("92b662ba518940d496342a7bfca8aa07ff1e55fc369e28b0d28449100dffb278");
  expect(digest("0x91A471C9B99fc0Cd41C89E84acF9A8Ea1EEe6efa")).toBe("65a7645f1de3c07295e65163a823fac5af0c2de08dd4652d8031f4e8bf5daf5e");
});

test("an owner name draws one person in any letter case", () => {
  const svg = person("CopperCove");
  expect(svg).toStartWith("<svg");
  expect(person("coppercove")).toBe(svg);
});

test("anything but an address draws no robot", () => {
  for (const input of ["", "0x123", "0xZZ8B308bE3F0374bdeE3Ac0Be90198F4bB052958"]) expect(robot(input)).toBeUndefined();
});

test("anything but an owner name draws no person", () => {
  for (const input of ["", "copper-cove", "SixteenCharsLong", "0x998B308bE3F0374bdeE3Ac0Be90198F4bB052958"]) expect(person(input)).toBeUndefined();
});

test("a share picture's robot drops the mask over its whole square, and nothing else", () => {
  // 0x17b3…8A35 draws a camo texture under that mask (about half the robots do); any other mask is left alone.
  const textured = robot("0x17b3BA57D870FD6f90a5a3594EBa44d3B1118A35") ?? "";
  expect(textured).toContain('mask="url(#botttsNeutral-a)"');
  const flat = unmasked(textured);
  expect(flat).not.toContain("<mask");
  expect(flat).not.toContain("mask=");
  expect(flat.replace(/<g>/, "")).toBe(textured.replace(/<mask id="botttsNeutral-a"[^>]*>.*?<\/mask><g mask="url\(#botttsNeutral-a\)">/, ""));
  const mouth = '<svg><mask id="m" style="mask-type:luminance"><path d="M14 6h40v18H14z"/></mask><g mask="url(#m)"><rect/></g></svg>';
  expect(unmasked(mouth)).toBe(mouth);
});
