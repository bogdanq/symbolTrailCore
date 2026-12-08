/** Области и продолжения используют один и тот же выбор кандидата. */
import type { QuerySource } from "../../../types.ts";
import { cardMore, limitOf } from "../shared/index.ts";
import { selectCardPage } from "../shared/continuation.ts";
import {
  candidateMore,
  selectedCandidate,
} from "../shared/candidate-selection.ts";
import type { ContextArgs } from "./args.ts";
import type { ContextModel } from "./model.ts";

export function incomingPageScope(args: ContextArgs, model: ContextModel) {
  const selection = cardMore(args.more);
  const candidate = selectedCandidate(args.more);
  const requested = candidate ? candidate.scope : selection.key;
  const all = candidate ? candidate.scope === "all" : selection.all;

  const file =
    requested === "all"
      ? undefined
      : (requested ?? (model.library && !all ? model.of.file : undefined));

  return {
    file,
    all: candidate
      ? candidate.scope != null
      : selection.all || selection.key != null,
    key: candidate
      ? candidateMore({ ...candidate, scope: file ?? "all" })
      : file,
    openAll: candidate ? candidateMore({ ...candidate, scope: "all" }) : "all",
  };
}

const directionLimits = {
  incoming: "CONTEXT_INCOMING_LIST",
  outgoing: "CONTEXT_OUTGOING_LIST",
  both: "CONTEXT_LIST",
} as const;

export function contextPage<T>(
  src: QuerySource,
  args: ContextArgs,
  rows: readonly T[],
  { all, key }: { all: boolean; key?: string },
) {
  const direction = args.direction ?? "both";

  return selectCardPage(
    src,
    "context",
    args,
    rows,
    all ? Infinity : limitOf(src, directionLimits[direction]),
    key,
  );
}
