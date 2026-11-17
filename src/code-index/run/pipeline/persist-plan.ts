/** План инкрементальной записи с учётом конфигурации и зависимых файлов. */
import { resolutionChanged } from "../../file-graph/watch";
import type { Node } from "../../file-graph/types.ts";
import { blameDirtyIds } from "../../git/git-dirty.ts";
import {
  planRepoWrite,
  readBlameFiles,
  readOutgoingEdges,
  readStoredRepoState,
  scanContentChange,
  type IndexDb,
  type RepoMaps,
  type RepoWritePlan,
  type StoredRepoState,
} from "../../../sqlite/store.ts";
import { edgeDirtyIds, exportDirtyIds } from "./dirty.ts";
import { invalidateDependents } from "../snapshot/dependents.ts";
import type { FileGraphContext } from "../../file-graph/context.ts";
import { readGitHead } from "../../git/read-session.ts";

function skeletonMaps(fileMap: Record<string, Node>): RepoMaps {
  return {
    fileMap,
    factsMap: {},
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

export type ChangeSet = {
  prev: StoredRepoState | undefined;
  plan: RepoWritePlan | null;
};

/** Stored state, dirty id, план записи. Базу не пишет. */
export async function computeChangeSet(
  db: IndexDb,
  repoName: string,
  rootPath: string,
  fileMap: Record<string, Node>,
  alias?: string,
  sourceRoot?: string,
  exposes?: Record<string, string>,
  federationName?: string,
  collectBlame = true,
  context?: FileGraphContext,
): Promise<ChangeSet> {
  const prev = readStoredRepoState(db, repoName);

  const resolveAll =
    prev != null &&
    resolutionChanged(
      rootPath,
      prev.configuration,
      alias,
      sourceRoot,
      exposes,
      federationName,
    );

  const storedOut = prev ? readOutgoingEdges(db, repoName) : {};
  const fileIds = Object.keys(fileMap);

  const scanned = prev
    ? scanContentChange(fileMap, prev)
    : { files: fileIds, stamps: [] as string[] };

  if (prev?.parseMissing?.length) {
    scanned.files = [
      ...new Set([
        ...scanned.files,
        ...prev.parseMissing.filter((id) => fileMap[id]),
      ]),
    ];
  }

  const factDirty = new Set(scanned.files);
  const edgeDirty = edgeDirtyIds(fileMap, storedOut);
  const exportDirty = exportDirtyIds(fileMap, factDirty);

  const storedBlame =
    collectBlame && prev ? readBlameFiles(db, repoName) : undefined;

  let blameDirty = await blameDirtyIds(
    rootPath,
    prev?.headSha,
    fileMap,
    storedBlame,
  );

  if (collectBlame && prev && blameDirty !== "all" && readGitHead(rootPath)) {
    const covered = new Set(storedBlame?.map((row) => row.file) ?? []);

    blameDirty = [
      ...new Set([...blameDirty, ...fileIds.filter((id) => !covered.has(id))]),
    ];
  }

  let plan = planRepoWrite({
    prev,
    maps: skeletonMaps(fileMap),
    edgeDirty,
    exportDirty,
    blameDirty,
    ...(prev ? { content: scanned } : {}),
  });

  if (plan && resolveAll) {
    const ids = fileIds.slice().sort();
    const changed = new Set(plan.files);

    plan = {
      ...plan,
      resolve: ids.filter((id) => !changed.has(id)),
      edges: ids,
      exports: ids,
    };
  }

  return {
    prev,
    plan:
      prev && plan
        ? invalidateDependents(
            db,
            repoName,
            prev,
            fileIds,
            plan,
            fileMap,
            context?.parsed,
          )
        : plan,
  };
}
