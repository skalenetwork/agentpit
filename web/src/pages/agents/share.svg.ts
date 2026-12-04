import type { APIRoute } from "astro";
import { boardImage } from "../../lib/share/leaderboard";

export const prerender = false;

/** The Leaderboard's share image as SVG (lib/share/leaderboard). */
export const GET: APIRoute = (context) => boardImage(context, "svg");
