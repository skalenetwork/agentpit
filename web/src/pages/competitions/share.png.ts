import type { APIRoute } from "astro";
import { competitionsImage } from "../../lib/share/competitions";

export const prerender = false;

/** The share image of the competitions as PNG (lib/share/competitions). */
export const GET: APIRoute = (context) => competitionsImage(context, "png");
