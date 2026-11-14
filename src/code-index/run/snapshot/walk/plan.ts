import * as path from "node:path";
import {
  openIndexRead,
  planRepoWrite,
  type RepoMaps,
  type RepoWritePlan,
} from "../../../../sqlite/store.ts";
import type { Node } from "../../../file-graph/types.ts";
import { invalidateDependents } from "../dependents.ts";
import type { IndexWalk } from "../changes.ts";
import type { SnapshotStored } from "../stored.ts";
import type { SnapshotInput } from "../work.ts";
import type { WalkBlame } from "./blame.ts";

function planMaps(fileMap: Record<string, Node>): RepoMaps {
  return {
    fileMap,
    factsMap: {},
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

export function createWalkPlan(options: {
  stored: SnapshotStored | undefined;
  change: IndexWalk;
  fileMap: Record<string, Node>;
  blameDirty: WalkBlame["dirty"];
}): RepoWritePlan | null {
  const { stored, change, fileMap, blameDirty } = options;

  // Смена конфигов требует пересчёта фактов даже при прежних хешах.
  if (!stored || change.parseAll) return null;

  return planRepoWrite({
    prev: stored.prev,
    maps: planMaps(fileMap),
    ...(blameDirty != null ? { blameDirty } : {}),
  });
}

export function invalidateWalkPlan(
  input: SnapshotInput,
  stored: SnapshotStored | undefined,
  fileMap: Record<string, Node>,
  plan: RepoWritePlan | null,
): RepoWritePlan | null {
  if (!plan || !stored || !input.dbPath) return plan;

  const db = openIndexRead(path.resolve(input.dbPath));

  try {
    return invalidateDependents(
      db,
      input.name,
      stored.prev,
      Object.keys(fileMap),
      plan,
    );
  }

  finally {
    db.close();
  }
}
