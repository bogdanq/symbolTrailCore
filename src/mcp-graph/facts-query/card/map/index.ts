/** Выбор области по пути или поисковой фразе. */
import { resolvePointsQuery } from "../../search/resolve.ts";
import type { QuerySource } from "../../../types.ts";
import { cachedModelAsync } from "../../model-cache.ts";
import { pickArea, type AlsoFolder } from "./query.ts";
import type { MapArgs } from "./args.ts";
import { printArea } from "./card.ts";
import { parseMapMore } from "./more.ts";
import { splitSemanticQuery } from "../../../parse-query.ts";

export type { MapArgs } from "./args.ts";

type MapPick =
  | { empty: true }
  | { empty: false; area: string; from: string; also?: AlsoFolder };

async function loadMapPick(
  src: QuerySource,
  args: MapArgs,
  phrase: string,
): Promise<MapPick> {
  const env = await resolvePointsQuery(src, { q: args.q, repo: args.repo });

  if (env.why?.reason === "no-semantic" || env.hits.length === 0)
    return { empty: true };

  const picked = pickArea(src, env.hits);

  if (!picked) return { empty: true };

  return {
    empty: false,
    area: picked.area,
    from: phrase,
    ...(picked.also ? { also: picked.also } : {}),
  };
}

export async function mapCard(
  src: QuerySource,
  args: MapArgs,
): Promise<string> {
  const prefix = args.prefix?.trim().replace(/\/+$/, "");

  if (prefix)
    return printArea(
      src,
      { area: prefix, repo: args.repo },
      args,
    );

  if (args.q === undefined) return "Укажи prefix или q";

  const phrase = args.q.trim();

  if (!phrase) return "no-semantic";

  const more = parseMapMore(args.more);
  const repo = args.repo ?? splitSemanticQuery(args.q).repo;

  if (more.area)
    return printArea(
      src,
      { area: more.area, repo },
      args,
    );

  const picked = await cachedModelAsync(
    src,
    "map",
    { q: args.q, repo: args.repo },
    () =>
      loadMapPick(
        src,
        args,
        phrase,
      ),
  );

  if (picked.empty) return "no-semantic";

  return printArea(
    src,
    { area: picked.area, repo },
    args,
    {
      from: picked.from,
      ...(picked.also ? { also: picked.also } : {}),
    },
  );
}
