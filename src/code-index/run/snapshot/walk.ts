/** Полный обход: ранний blame → разбор → план → факты → Git → результат. */
import { getAllFiles } from "../../file-graph/get-all-files.ts";
import { indexExclusions } from "../../file-graph/index-path.ts";
import { createFileMap, createRelativePath } from "../../file-graph/nodes.ts";
import type { createJavascriptPack } from "../../lang/index.ts";
import type { IndexWalk } from "./changes.ts";
import type { SnapshotStored } from "./stored.ts";
import type { SnapshotInput, SnapshotWork } from "./work.ts";
import {
  startWalkBlame,
  extendWalkBlame,
  finishWalkGit,
} from "./walk/blame.ts";
import { buildWalkFacts } from "./walk/facts.ts";
import { parseWalkGraph } from "./walk/graph.ts";
import { createWalkPlan, invalidateWalkPlan } from "./walk/plan.ts";
import { walkResult } from "./walk/result.ts";

export async function buildWalk(
  input: SnapshotInput,
  pack: ReturnType<typeof createJavascriptPack>,
  change: IndexWalk,
  stored?: SnapshotStored,
): Promise<SnapshotWork> {
  const nodes = createRelativePath(
    getAllFiles(
      input.path,
      pack.extensions,
      { exclusions: indexExclusions(input.exclude) },
    ),
    input.path,
  );

  const blame = await startWalkBlame(
    input,
    createFileMap(nodes),
    stored,
  );

  const graph = await parseWalkGraph(
    input,
    pack,
    nodes,
  );

  let plan = createWalkPlan({
    stored,
    change,
    fileMap: graph.fileMap,
    blameDirty: blame.dirty,
  });

  const full = plan == null || !stored?.prev.headSha;

  const partial = await extendWalkBlame(
    input,
    graph.fileMap,
    { full, plan },
    blame,
  );

  plan = invalidateWalkPlan(
    input,
    stored,
    graph.fileMap,
    plan,
  );

  const facts = buildWalkFacts(
    input,
    graph,
    { full, plan },
  );

  const git = await finishWalkGit(
    input,
    {
      fileMap: graph.fileMap,
      factsMap: facts.factsMap,
      partial,
    },
    blame,
  );

  return walkResult(
    input,
    graph,
    { facts, git, plan, blameMs: blame.totalMs },
  );
}
