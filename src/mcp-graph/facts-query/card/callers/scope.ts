/** Область callers и продолжение сохраняют один и тот же выбор кандидата. */
import { cardMore } from "../shared/index.ts";
import {
  candidateMore,
  selectedCandidate,
} from "../shared/candidate-selection.ts";
import type { CallersArgs } from "./args.ts";
import type { CallerModel } from "./model.ts";

export function callerPageScope(args: CallersArgs, model: CallerModel) {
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
    opened: candidate
      ? candidate.scope != null
      : selection.all || selection.key != null,
    key: candidate
      ? candidateMore({ ...candidate, scope: file ?? "all" })
      : file,
    openAll: candidate ? candidateMore({ ...candidate, scope: "all" }) : "all",
  };
}
