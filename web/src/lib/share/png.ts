/**
 * A view as PNG (resvg over render.ts's SVG), for what is drawn at build only: the pages' link-preview cards
 * (pages/og/[card].png), prerendered in Node. Never import it from a route the Worker serves: one PNG takes resvg
 * 0.3 to 1.5 s of CPU, past the Workers Free plan's 10 ms (render.ts).
 *
 * resvg's tree and its pixels live in its WebAssembly memory until freed, and that memory never shrinks: left to the
 * garbage collector they pile up a render at a time (an og card's pixels are 3 MB). So both are freed here, the PNG
 * being a copy in JavaScript's memory.
 */
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm?module";
import type { Node } from "./h";
import { toSvg } from "./render";

let ready: Promise<void> | undefined;

// A dev server's reload keeps the module: resvg refuses a second start, and the first one still stands.
const start = () => (ready ??= initWasm(resvgWasm).catch((error: Error) => (/already/i.test(error.message) ? undefined : Promise.reject(error))));

/** The view as PNG, w by h. */
export const toPng = async (node: Node, w: number, h: number): Promise<Uint8Array> => {
  const [svg] = await Promise.all([toSvg(node, w, h), start()]);
  const tree = new Resvg(svg, { fitTo: { mode: "width", value: w } });
  try {
    const pixels = tree.render();
    try {
      return pixels.asPng();
    } finally {
      pixels.free();
    }
  } finally {
    tree.free();
  }
};
