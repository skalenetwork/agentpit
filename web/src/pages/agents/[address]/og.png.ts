import type { APIRoute } from "astro";
import { gone } from "../../../lib/share/serve";
import { ADDRESS } from "../../../lib/site/links";

export const prerender = false;

/** The agent's link preview without its hour: a move to this hour's (og/[hour].png), never cached. */
export const GET: APIRoute = ({ params }) => {
  const address = params.address ?? "";
  if (!ADDRESS.test(address)) return gone(404);
  return new Response(null, { status: 302, headers: { location: `/agents/${address}/og/${new Date().toISOString().slice(0, 13)}.png`, "cache-control": "no-store" } });
};
