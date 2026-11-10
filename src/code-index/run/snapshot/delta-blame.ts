/** Параллельный сбор blame только для выбранных файлов delta. */
import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import {
  collectBlame,
  emptyGitIssueMaps,
  finishGitMap,
  type GitIssueMaps,
} from "../../git/build-git.ts";
import type { IndexDelta } from "./changes.ts";
import { filesOf, type SnapshotInput } from "./work.ts";

function sliceMap(
  fileMap: Record<string, Node>,
  ids: readonly string[],
): Record<string, Node> {
  const out: Record<string, Node> = {};

  for (const id of ids) {
    const node = fileMap[id];

    if (node) out[id] = node;
  }

  return out;
}

type DeltaBlame = {
  ids: string[];
  collect: ReturnType<typeof collectBlame> | undefined;
};

export function startBlame(
  input: SnapshotInput,
  fileMap: Record<string, Node>,
  change: IndexDelta,
): DeltaBlame {
  const ids = change.plan.blame.filter((id) => fileMap[id]);

  if (ids.length === 0) return { ids, collect: undefined };

  let done = 0;

  const collect = collectBlame(
    input.path,
    filesOf(fileMap, ids),
    () => {
      done += 1;
      input.onBlame?.(done, ids.length);
    },
  );

  return { ids, collect };
}

export async function finishBlame(
  input: SnapshotInput,
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  blame: DeltaBlame,
): Promise<{ git: GitIssueMaps; blameMs: number }> {
  if (!blame.collect)
    return { git: emptyGitIssueMaps(input.issue), blameMs: 0 };

  const blameStart = performance.now();
  const collected = await blame.collect;
  const blameMs = performance.now() - blameStart;

  const git = finishGitMap(
    sliceMap(fileMap, blame.ids),
    factsMap,
    collected,
    input.issue,
  );

  return { git, blameMs };
}
