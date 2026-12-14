/**
 * The share images' renderer: a view's elements to SVG (satori: layout, and the type turned to paths, so the SVG needs
 * no fonts). satori's layout engine runs as a WebAssembly module imported at build time, the only way a Cloudflare
 * Worker runs WebAssembly, and starts once per isolate. satori stays on 0.32, the last release before it loads HarfBuzz
 * from a URL at import (a Worker has none). The type is Allo, as static cuts of the site's variable faces
 * (assets/share/fonts, made with fontTools' instancer: UI at the reading, medium and semibold weights, Display at 470,
 * 500 and 600 with ROND at rest), since satori reads neither variable fonts nor WOFF2.
 *
 * The Worker draws SVG only. A PNG takes resvg 0.3 to 1.5 s of CPU, and the Workers Free plan allows 10 ms a request:
 * past it Cloudflare stops the isolate, and every page it was serving answers an empty 503. So the share studio turns
 * the SVG into a PNG in the browser (scripts/studio.js), and a PNG is drawn on the server only at build (png.ts).
 */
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
    await init(yoga);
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
