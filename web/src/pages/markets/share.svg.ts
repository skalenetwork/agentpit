import type { APIRoute } from "astro";
import { marketsImage } from "../../lib/share/markets";

export const prerender = false;

/** The share image of the markets agents hold as SVG (lib/share/markets). */
export const GET: APIRoute = (context) => marketsImage(context, "svg");
