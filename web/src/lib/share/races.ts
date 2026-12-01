/**
 * A competition's share images, as routes (pages/competitions/[slug]/share.svg and share.png, and its og/ card): the
 * race from the API, the options from the query (competition.ts, parse), drawn and cached by URL, for a month once the
 * race is final and five minutes before that. unlessFinal answers instead when the race is not final yet (the og/
 * card's final slot, which moves to the hour until then).
 */
import type { APIContext } from "astro";
import { competition } from "../api";
import { nowSeconds, SLUG } from "../site/links";
import { parse, raceCard } from "./competition";
import { shareImage } from "./route";
import type { Kind } from "./serve";
import { gone } from "./serve";

export const raceImage = (context: APIContext, kind: Kind, query = context.url.searchParams, unlessFinal?: () => Response): Promise<Response> => {
  const slug = context.params.slug ?? "";
  if (!SLUG.test(slug)) return Promise.resolve(gone(404));
  return shareImage(
    context,
    kind,
    () => competition(slug),
    (race) => {
      const o = parse(query, race);
      return { node: raceCard(race, nowSeconds(), o), size: o.size, maxAge: race.final ? 2_592_000 : 300 };
    },
    (race) => (unlessFinal && !race.final ? unlessFinal() : undefined),
  );
};
