/**
 * A competition's share image, as a route (pages/competitions/[slug]/share.svg): the race from the API, the options
 * from the query (competition.ts, parse), drawn and cached by URL, for a month once the race is final and five minutes
 * before that.
 */
import type { APIContext } from "astro";
import { competition } from "../api";
import { nowSeconds, SLUG } from "../site/links";
import { isVerifying } from "../site/race";
import { parse, raceCard } from "./competition";
import { shareImage } from "./route";
import { gone } from "./serve";

export const raceImage = (context: APIContext): Promise<Response> => {
  const slug = context.params.slug ?? "";
  if (!SLUG.test(slug)) return Promise.resolve(gone(404));
  return shareImage(
    context,
    async () => {
      const race = await competition(slug);
      // Kept for a month once final, so nothing is drawn while the winners are being verified.
      return race && isVerifying(race) ? null : race;
    },
    (race) => {
      const o = parse(context.url.searchParams, race);
      return { node: raceCard(race, nowSeconds(), o), size: o.size, maxAge: race.final ? 2_592_000 : 300 };
    },
  );
};
