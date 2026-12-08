/** Исходящие вызовы с выбором формы и страницы. */
import type { QuerySource } from "../../../types.ts";
import { calleeText, cardMore } from "../shared/index.ts";
import { selectedCandidate } from "../shared/candidate-selection.ts";
import type { ContextArgs } from "./args.ts";
import type { ContextModel } from "./model.ts";
import { contextPage } from "./scope.ts";

export function selectOutgoingPage(
  src: QuerySource,
  args: ContextArgs,
  model: ContextModel,
) {
  const selection = cardMore(args.more);
  const candidate = selectedCandidate(args.more);
  const form = candidate ? undefined : selection.key;
  const { calls } = model;

  const picked = form
    ? calls.filter((site) => calleeText(site, false) === form)
    : calls;

  const page = contextPage(
    src,
    args,
    picked,
    {
      all: selection.all || form != null || candidate?.scope === "all",
      key: selection.key,
    },
  );

  return { ...page, total: picked.length };
}
