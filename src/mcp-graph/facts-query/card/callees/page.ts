/** Фильтр callee предшествует курсору; известные цели выводятся из его префикса. */
import type { QuerySource } from "../../../types.ts";
import { calleeText, cardMore, limitOf } from "../shared/index.ts";
import { selectCardPage } from "../shared/continuation.ts";
import { definitionKey, resolveDefinitions } from "./definition-targets.ts";
import type { CalleesArgs, CalleesModel } from "./model.ts";

export function loadCalleesPage(
  src: QuerySource,
  args: CalleesArgs,
  model: CalleesModel,
) {
  const selection = cardMore(args.more);

  const picked = selection.key
    ? model.sites.filter((site) => calleeText(site, false) === selection.key)
    : model.sites;

  const page = selectCardPage(
    src,
    "callees",
    args,
    picked,
    selection.all || selection.key != null
      ? Infinity
      : limitOf(src, "CALLEES_LIST"),
    selection.key,
  );

  const repo = model.of.repo ?? args.repo;
  const previous = picked.slice(0, page.start);
  const known = new Set(previous.map((site) => definitionKey(site, repo)));

  const definitions = resolveDefinitions(
    src,
    page.sites,
    repo,
  );

  return {
    ...page,
    total: picked.length,
    previous,
    definitions: {
      total: definitions.length,
      targets: definitions,
      fresh: definitions.filter((target) => !known.has(target.key)),
    },
  };
}
