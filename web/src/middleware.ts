import { defineMiddleware } from "astro:middleware";
import { shortenQueryVariant } from "./lib/cache";
import { edge } from "./lib/headers";

export const onRequest = defineMiddleware(async (context, next) => {
  // Before next() only: after it, set() would re-enable a cache the page turned off.
  shortenQueryVariant(context);
  return edge(await next());
});
