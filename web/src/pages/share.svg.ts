import type { APIRoute } from "astro";
import { homeImage } from "../lib/share/home";

export const prerender = false;

/** AgentPit's own share image as SVG (lib/share/home). */
export const GET: APIRoute = (context) => homeImage(context, "svg");
