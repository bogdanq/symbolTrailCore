/** Область поиска и точная страница; счётчики свёртки не равны сырым попаданиям. */
import type { QuerySource } from "../../../types.ts";
import { cardMore, limitOf } from "../shared/index.ts";
import { selectCardPage } from "../shared/continuation.ts";
import type { FindArgs, FindModel } from "./model.ts";

export function loadFindPage(
  src: QuerySource,
  args: FindArgs,
  model: FindModel,
) {
  const scope = cardMore(args.more);

  const hits = scope.key
    ? model.hits.filter((hit) => hit.file === scope.key)
    : model.hits;

  const raw = scope.key
    ? model.raw.filter((hit) => hit.file === scope.key)
    : model.raw;

  const limit = limitOf(
    src,
    model.options.annotated ? "FIND_LIST" : "FIND_NAME",
  );

  const page = selectCardPage(
    src,
    "find",
    args,
    hits,
    scope.all || scope.key != null || model.options.atLine ? Infinity : limit,
    scope.key,
  );

  const grouped = scope.key
    ? model.liftedFiles.has(scope.key)
    : model.liftedFiles.size > 0;

  if (grouped) {
    const selectors = Object.fromEntries(
      Object.entries(args).filter(
        ([key, value]) => key !== "more" && value !== undefined,
      ),
    );

    const rawArgs = {
      ...selectors,
      raw: true,
      ...(scope.key ? { more: scope.key } : {}),
    };

    page.notes.push(
      `grouping · raw ${raw.length} · points ${hits.length} · selection counts grouped points; raw addresses via open`,
      `open find({ queries: [${JSON.stringify(rawArgs)}] })`,
    );
  }

  return {
    ...page,
    total: hits.length,
    files: new Set(hits.map((hit) => `${hit.repo ?? ""}\0${hit.file}`)).size,
  };
}
