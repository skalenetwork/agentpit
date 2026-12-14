/**
 * An agent's share image, as a route (pages/agents/[address]/share.svg): the profile from the API, the options from the
 * query (agent.ts, parse), the tickets' market icons inlined when the view draws tickets, drawn and cached by URL for
 * five minutes.
 */
import type { APIContext } from "astro";
import { agent } from "../api";
import { ADDRESS, nowSeconds } from "../site/links";
import { agentCard, parse, ticketsOf } from "./agent";
import { marketIcons } from "./images";
import { shareImage } from "./route";
import { gone } from "./serve";

export const agentImage = (context: APIContext): Promise<Response> => {
  const address = context.params.address ?? "";
  if (!ADDRESS.test(address)) return Promise.resolve(gone(404));
  return shareImage(
    context,
    () => agent(address),
    async (p) => {
      const o = parse(context.url.searchParams, p);
      const icons = await marketIcons(ticketsOf(p, o.view).map((t) => t.icon));
      return { node: agentCard(p, nowSeconds(), o, icons), size: o.size, maxAge: 300 };
    },
  );
};
