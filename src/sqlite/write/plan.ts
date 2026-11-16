/** Совместимый вход планирования; сбор состояния отделён от расчёта слоёв. */
import type { RepoWritePlan } from "../types";
import { scanContentChange } from "./planning/source-state.ts";
import {
  calculateRepoWrite,
  type RepoPlanInput,
} from "./planning/repo-plan.ts";

export {
  contentHashOf,
  fileStampOf,
  headShaOf,
  scanContentChange,
} from "./planning/source-state.ts";

export { uniqueIds, outEdgesChanged } from "./planning/repo-plan.ts";
export { updateHeadSha } from "./repo-state.ts";

export function planRepoWrite(args: RepoPlanInput): RepoWritePlan | null {
  if (!args.prev) return null;

  const content =
    args.content ?? scanContentChange(args.maps.fileMap, args.prev);

  return calculateRepoWrite({ ...args, prev: args.prev, content });
}
