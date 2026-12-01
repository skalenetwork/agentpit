/**
 * An agent's share images, as routes (pages/agents/[address]/share.svg and share.png, and its og/ card): the profile
 * from the API, the options from the query (agent.ts, parse), the tickets' market icons inlined when the view draws
 * tickets, drawn and cached by URL for five minutes (the og/ card for as long as it asks).
 */
import type { APIContext } from "astro";
import { agent } from "../api";
import { ADDRESS, nowSeconds } from "../site/links";
import { agentCard, parse, ticketsOf } from "./agent";
import { marketIcons } from "./images";
import { shareImage } from "./route";
import { gone, type Kind } from "./serve";

export const agentImage = (context: APIContext, kind: Kind, query = context.url.searchParams, maxAge = 300): Promise<Response> => {
  const address = context.params.address ?? "";
  if (!ADDRESS.test(address)) return Promise.resolve(gone(404));
  return shareImage(
    context,
    kind,
    () => agent(address),
    async (p) => {
      const o = parse(query, p);
      const icons = await marketIcons(ticketsOf(p, o.view).map((t) => t.icon));
      return { node: agentCard(p, nowSeconds(), o, icons), size: o.size, maxAge };
    },
  );
};
