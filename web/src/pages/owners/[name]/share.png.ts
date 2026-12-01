import type { APIRoute } from "astro";
import { ownerImage } from "../../../lib/share/owner";

export const prerender = false;

/** The owner's share image as PNG (lib/share/owner). */
export const GET: APIRoute = (context) => ownerImage(context, "png");
