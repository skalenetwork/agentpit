import type { APIRoute } from "astro";
import { gone, moved } from "../../../lib/share/serve";
import { ADDRESS } from "../../../lib/site/links";

export const prerender = false;

/** The agent's link preview without its hour: a move to this hour's (og/[hour].png), never cached. */
export const GET: APIRoute = (context) => {
  const address = context.params.address ?? "";
  if (!ADDRESS.test(address)) return gone(404);
  return moved(context, `/agents/${address}/og/${new Date().toISOString().slice(0, 13)}.png`);
};
