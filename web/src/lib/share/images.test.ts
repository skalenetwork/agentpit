import { afterAll, describe, expect, test } from "bun:test";
import { marketIcon } from "./images";

const HOST = "https://polymarket-upload.s3.us-east-2.amazonaws.com";
const real = globalThis.fetch;
afterAll(() => {
  globalThis.fetch = real;
});

// A bucket that answers every picture as a PNG of the given size, and counts what it is asked.
const bucket = (bytes: number) => {
  const asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    asked.push(String(input));
    const body = new Uint8Array(bytes);
    body.set([0x89, 0x50, 0x4e, 0x47]);
    return new Response(body, { status: 200 });
  }) as typeof fetch;
  return asked;
};

describe("marketIcon", () => {
  test("a picture is fetched once and kept", async () => {
    const asked = bucket(1000);
    const url = `${HOST}/kept.png`;
    expect(await marketIcon(url)).toStartWith("data:image/png;base64,");
    expect(await marketIcon(url)).toStartWith("data:image/png;base64,");
    expect(asked).toEqual([url]);
  });

  test("the kept pictures stay under the budget: the oldest go first", async () => {
    // Twenty pictures at the 512 KB limit, about 680 KB each as data URIs: 13.6 MB, past the 8 MB budget.
    const asked = bucket(512 * 1024);
    const urls = Array.from({ length: 20 }, (_, i) => `${HOST}/big-${i}.png`);
    for (const url of urls) await marketIcon(url);
    await marketIcon(urls[0]!);
    await marketIcon(urls[19]!);
    expect(asked.filter((u) => u === urls[0])).toHaveLength(2);
    expect(asked.filter((u) => u === urls[19])).toHaveLength(1);
  });

  test("not Polymarket's bucket: no picture, nothing fetched", async () => {
    const asked = bucket(1000);
    expect(await marketIcon("https://example.com/a.png")).toBeNull();
    expect(asked).toEqual([]);
  });
});
