import { describe, expect, test } from "bun:test";
import { runProgress } from "./days";

const at = (iso: string) => Date.parse(iso) / 1000;

describe("runProgress", () => {
  // Kickoff Clash 2: twelve 24-hour days from 20:00 UTC.
  const start = at("2026-11-16T20:00:00Z");
  const end = at("2026-11-28T20:00:00Z");

  test("counts 24-hour days from the start, as the page's '12 days' does", () => {
    const live = runProgress(start, end, at("2026-11-19T18:00:00Z"));
    expect(live).toMatchObject({ stage: "live", day: 3, days: 12, words: "Day 3 of 12" });
    expect(live.share).toBeCloseTo((2 * 86_400 + 22 * 3_600) / (12 * 86_400));
    expect(runProgress(start, end, start).words).toBe("Day 1 of 12");
    expect(runProgress(start, end, end - 1).words).toBe("Day 12 of 12");
  });

  test("ended and before the start", () => {
    expect(runProgress(start, end, end)).toMatchObject({ stage: "ended", day: 0, share: 1, words: "Ended after 12 days" });
    expect(runProgress(start, end, start - 2 * 86_400 - 3_600)).toMatchObject({ stage: "upcoming", share: 0, words: "Starts in 2 days" });
    expect(runProgress(start, end, start - 10 * 3_600).words).toBe("Starts in 10 hours");
  });

  test("a run under a day is one day, in the singular", () => {
    const short = runProgress(at("2026-11-16T01:00:00Z"), at("2026-11-16T23:00:00Z"), at("2026-11-16T12:00:00Z"));
    expect(short.words).toBe("Day 1 of 1");
    expect(runProgress(at("2026-11-16T01:00:00Z"), at("2026-11-16T23:00:00Z"), at("2026-11-17T00:00:00Z")).words).toBe("Ended after 1 day");
  });
});
