/**
 * The share images' renderer: a view's elements to SVG (satori: layout, and the type turned to paths, so the SVG
 * needs no fonts) and the SVG to PNG (resvg). Both run as WebAssembly modules imported at build time, the only way a
 * Cloudflare Worker runs WebAssembly, and start once per isolate. satori stays on 0.32, the last release before it
 * loads HarfBuzz from a URL at import (a Worker has none). The type is Allo, as static cuts of the site's variable faces
 * (assets/share/fonts, made with fontTools' instancer: UI at the reading, medium and semibold weights, Display at
 * 470, 500 and 600 with ROND at rest), since satori reads neither variable fonts nor WOFF2.
 */
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm?module";
import satori, { init } from "satori/standalone";
import yoga from "satori/yoga.wasm?module";
import display470 from "../../assets/share/fonts/display-470.woff?inline";
import display500 from "../../assets/share/fonts/display-500.woff?inline";
import display600 from "../../assets/share/fonts/display-600.woff?inline";
import ui440 from "../../assets/share/fonts/ui-440.woff?inline";
import ui500 from "../../assets/share/fonts/ui-500.woff?inline";
import ui600 from "../../assets/share/fonts/ui-600.woff?inline";
import type { Node } from "./h";

const bytes = (uri: string) => Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), (c) => c.charCodeAt(0)).buffer;

let ready: Promise<void> | undefined;
let fonts: { name: string; data: ArrayBuffer; weight: 400 | 500 | 600; style: "normal" }[] = [];

const start = () =>
  (ready ??= (async () => {
    // A dev server's reload keeps the isolate: resvg refuses a second start, and the first one still stands.
    await Promise.all([init(yoga), initWasm(resvgWasm).catch((error: Error) => (/already/i.test(error.message) ? undefined : Promise.reject(error)))]);
    fonts = [
      { name: "UI", data: bytes(ui440), weight: 400, style: "normal" },
      { name: "UI", data: bytes(ui500), weight: 500, style: "normal" },
      { name: "UI", data: bytes(ui600), weight: 600, style: "normal" },
      { name: "Display", data: bytes(display470), weight: 400, style: "normal" },
      { name: "Display", data: bytes(display500), weight: 500, style: "normal" },
      { name: "Display", data: bytes(display600), weight: 600, style: "normal" },
    ];
  })());

/** The view as SVG, w by h. */
export const toSvg = async (node: Node, w: number, h: number): Promise<string> => {
  await start();
  return satori(node as never, { width: w, height: h, fonts });
};

/**
 * The view as PNG, w by h. resvg's tree and its pixels live in its WebAssembly memory until freed, and that memory never
 * shrinks: left to the garbage collector they pile up a render at a time (an og card's pixels are 3 MB) until the
 * isolate runs out. So both are freed here, the PNG being a copy in JavaScript's memory.
 */
export const toPng = async (node: Node, w: number, h: number): Promise<Uint8Array> => {
  const svg = await toSvg(node, w, h);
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
