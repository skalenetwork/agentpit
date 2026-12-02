import { useSyncExternalStore } from "react";

/**
 * The time in seconds, ticking every `every` ms while the tab is visible.
 * Countdowns and "x minutes ago" read this rather than a query's
 * `dataUpdatedAt`, which only moves when that query polls.
 */
export const useNow = (every = 5_000) =>
  useSyncExternalStore(
    (changed) => {
      const timer = setInterval(() => document.visibilityState === "visible" && changed(), every);
      document.addEventListener("visibilitychange", changed);
      return () => {
        clearInterval(timer);
        document.removeEventListener("visibilitychange", changed);
      };
    },
    () => Math.floor(Date.now() / every) * (every / 1000),
  );
