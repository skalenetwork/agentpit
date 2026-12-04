import type { APIRoute } from "astro";
import { raceImage } from "../../../lib/share/races";

export const prerender = false;

/** The race's share image as PNG (lib/share/races). */
export const GET: APIRoute = (context) => raceImage(context, "png");
