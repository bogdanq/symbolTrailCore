/** Выбор потребителей принадлежит run; fact-graph получает уже недоверенный срез. */
import {
  readResolutionDependencies,
  readParsedFiles,
  type IndexDb,
  type RepoWritePlan,
  type StoredRepoState,
} from "../../../sqlite/store.ts";
import type { Node } from "../../file-graph/types.ts";
import type { ParsedFile } from "../parse/parse-pool.ts";
import { dependentGraph, walkDependents } from "./dependent-graph.ts";

/** Обратный обход до неподвижной точки; Set ограничивает циклы и повторные посещения. */
export function invalidateDependents(
  db: IndexDb,
  repoName: string,
  prev: StoredRepoState,
  alive: readonly string[],
  plan: RepoWritePlan,
  fileMap?: Record<string, Node>,
  syntax?: Map<string, ParsedFile>,
): RepoWritePlan {
  const present = new Set(alive);
  const changed = new Set(plan.files);

  const { pending, pathsChanged } = pendingChanges(
    prev.files,
    present,
    plan,
  );

  if (pending.length === 0) return plan;

  const storedSyntax = readParsedFiles(
    db,
    repoName,
    {
      allowStale: true,
      metadataOnly: true,
      files: pending,
    },
  );

  const globalChanged = pending.some(
    (id) =>
      storedSyntax.get(id)?.affectsGlobalScope ||
      syntax?.get(id)?.affectsGlobalScope,
  );

  // Новый путь способен перехватить уже разрешённый импорт, у которого не было ребра к нему.

  if (pathsChanged || globalChanged) {
    pending.push(...alive);
  }

  const consumers = dependentGraph(
    readResolutionDependencies(db, repoName),
    repoName,
    fileMap,
  );

  const visited = walkDependents(consumers, pending);

  const resolve = [...visited]
    .filter((id) => present.has(id) && !changed.has(id))
    .sort();

  if (resolve.length === 0) return plan;

  return {
    ...plan,
    resolve,
    edges: [...new Set([...plan.edges, ...resolve])].sort(),
    exports: [...new Set([...plan.exports, ...resolve])].sort(),
  };
}

function pendingChanges(
  storedFiles: StoredRepoState["files"],
  present: ReadonlySet<string>,
  plan: RepoWritePlan,
) {
  const changed = new Set(plan.files);

  const pending = [
    ...changed,
    ...(plan.resolve ?? []),
    ...plan.edges,
    ...plan.exports,
  ];

  let pathsChanged = plan.files.some((id) => !storedFiles[id]);

  for (const id of Object.keys(storedFiles)) {
    if (!present.has(id)) {
      pending.push(id);
      pathsChanged = true;
    }
  }

  return { pending, pathsChanged };
}
