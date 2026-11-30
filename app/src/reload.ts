const KEY = "agentpit.reloaded_at";
/** A second chunk failure within this long of a reload means reloading does not help: show the reload button instead of looping. */
export const WINDOW = 60_000;

type Store = Pick<Storage, "getItem" | "setItem">;

let triggered = false;

/** Whether a reload is already under way in this page. */
export const reloading = () => triggered;

/** Records a reload at `now` and says yes, unless this tab reloaded for this reason within `WINDOW` or cannot remember that it did. */
export const shouldReload = (storage: Store | undefined, now: number) => {
  try {
    const last = Number(storage?.getItem(KEY));
    if (!storage || (last && now - last < WINDOW)) return false;
    storage.setItem(KEY, String(now));
    return true;
  } catch {
    return false;
  }
};

/**
 * Reload into the current build, once. A tab opened before a deploy asks for
 * route chunks the new build no longer has; one reload fetches the new
 * index.html and its chunks. Returns false when this tab already reloaded for
 * that reason a moment ago (or storage is unavailable), so the caller shows a
 * "new version, reload" state instead of looping.
 */
export const reloadOnce = (storage: Store | undefined = globalThis.sessionStorage, now = Date.now(), reload = () => location.reload()) => {
  if (triggered) return true;
  if (!shouldReload(storage, now)) return false;
  triggered = true;
  reload();
  return true;
};

let background = 0;

/** Whether a load nobody is waiting on is under way (`quietly`): its failure is no reason to reload. */
export const quiet = () => background > 0;

/**
 * Loads a chunk ahead of need. A failure stays silent: whoever needs that
 * chunk later meets the same failure and handles it as usual.
 */
export const quietly = async (load: () => Promise<unknown>) => {
  background++;
  try {
    await load();
    return true;
  } catch {
    return false;
  } finally {
    background--;
  }
};
