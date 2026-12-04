/**
 * The share images' outside pictures (lib/share): a market's icon from Polymarket's bucket, fetched by the server and
 * inlined as a data URI, so the renderer never reaches out on its own and a picture that will not load just falls back
 * (the views draw a letter tile instead). Only that bucket, never a redirect (a Worker takes "manual", and a 3xx is not
 * ok), at most 512 KB, and only PNG, JPEG and GIF (what the renderer reads), told by their bytes, not by the header:
 * the bucket labels WebP and JPEG files image/png. An answer is kept in this isolate's memory for its life: a picture,
 * or the letter tile for one that is not there or not a kind the renderer reads. A picture that did not come in time,
 * or a bucket that did not answer, is asked for again after RETRY.
 */

const HOST = "polymarket-upload.s3.us-east-2.amazonaws.com";
const RETRY = 30_000;

/** The picture's type from its first bytes: PNG, JPEG or GIF, else null. */
const sniff = (b: Uint8Array): string | null =>
  b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
    ? "image/png"
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
      ? "image/jpeg"
      : b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38
        ? "image/gif"
        : null;

const ours = (url: string) => {
  try {
    return new URL(url).hostname === HOST;
  } catch {
    return false;
  }
};

/** The picture as a data URI; null when there is none to draw (kept); undefined when it did not come (asked again). */
const load = async (url: string): Promise<string | null | undefined> => {
  if (!ours(url)) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: "manual" });
    if (response.status >= 500 || response.status === 429) return undefined;
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    const kind = sniff(bytes);
    if (!kind || bytes.length > 512 * 1024) return null;
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${kind};base64,${btoa(bin)}`;
  } catch {
    // A timeout or a network error.
    return undefined;
  }
};

/** Each icon's answer, in flight or come; until is when a picture that did not come is asked for again. */
const cache = new Map<string, { readonly icon: Promise<string | null | undefined>; until: number }>();

/** A market icon as a data URI, or null when it is not Polymarket's or will not load. */
export const marketIcon = async (url: string | null): Promise<string | null> => {
  if (!url) return null;
  let kept = cache.get(url);
  if (!kept || Date.now() >= kept.until) {
    if (cache.size > 256) cache.clear();
    const entry = { icon: load(url), until: Number.POSITIVE_INFINITY };
    void entry.icon.then((icon) => {
      if (icon === undefined) entry.until = Date.now() + RETRY;
    });
    cache.set(url, entry);
    kept = entry;
  }
  return (await kept.icon) ?? null;
};

/** Every icon a set of tickets shows, inlined: url → data URI (or null). */
export const marketIcons = async (urls: readonly (string | null)[]): Promise<ReadonlyMap<string, string | null>> =>
  new Map(await Promise.all([...new Set(urls.filter((u): u is string => Boolean(u)))].map(async (u) => [u, await marketIcon(u)] as const)));
