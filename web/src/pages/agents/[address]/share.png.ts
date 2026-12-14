import type { APIRoute } from "astro";
import { gone, moved } from "../../../lib/share/serve";
import { ADDRESS } from "../../../lib/site/links";

export const prerender = false;

/** The agent's share image as PNG, an address old link previews still hold: the Worker draws no PNG (lib/share/render), so it moves to the agent's link preview. */
export const GET: APIRoute = (context) => {
  const address = context.params.address ?? "";
  return ADDRESS.test(address) ? moved(context, `/agents/${address}/og.png`) : gone(404);
};
