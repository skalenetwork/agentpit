import type { APIRoute } from "astro";
import { statsImage } from "../../lib/share/stats";

export const prerender = false;

/** The share image of the arena's stats as SVG (lib/share/stats). */
export const GET: APIRoute = (context) => statsImage(context, "svg");
