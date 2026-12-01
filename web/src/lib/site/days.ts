/**
 * Where a competition's run stands, in 24-hour days from its start. The day count is the one the page says everywhere
 * else ("12 days"), so the thin Meter in the Time left card ("Day 4 of 12") never contradicts the dates or the
 * countdown beside it. Pure, no class names; loads under plain bun (the tests).
 */
import { noun } from "../leaderboard";
import { span } from "./series";

const DAY = 86_400;

export interface RunProgress {
  stage: "upcoming" | "live" | "ended";
  /** Today's day of the run, 1-based, while live; else 0. */
  day: number;
  /** The run's length in whole 24-hour days, at least 1 (as the stat cards round it). */
  days: number;
  /** How much of the run is gone, 0 to 1. */
  share: number;
  /** The run in words: "Day 4 of 12", "Starts in 2 days", "Ended after 12 days". */
  words: string;
}

/** Where a run stands at `now`, all in Unix seconds. */
export const runProgress = (startsAt: number, endsAt: number, now: number): RunProgress => {
  const days = Math.max(1, Math.round((endsAt - startsAt) / DAY));
  const stage = now < startsAt ? "upcoming" : now >= endsAt ? "ended" : "live";
  const day = stage === "live" ? Math.min(days, Math.floor((now - startsAt) / DAY) + 1) : 0;
  const share = Math.min(1, Math.max(0, (now - startsAt) / Math.max(1, endsAt - startsAt)));
  const words = stage === "upcoming" ? `Starts in ${span(startsAt - now)}` : stage === "ended" ? `Ended after ${days} ${noun(days, "day")}` : `Day ${day} of ${days}`;
  return { stage, day, days, share, words };
};
