/** Правок нет: карта id, чтобы соседний снимок резолвил цель. Факты и чанки не читаются. */
import { emptyGitIssueMaps } from "../../git/build-git.ts";
import { readPkgName } from "../../file-graph/repo/repo-index.ts";
import { skeletonMap } from "./changes.ts";
import type { SnapshotInput, SnapshotWork } from "./work.ts";

export function quietWork(
  input: SnapshotInput,
  fileIds: readonly string[],
): SnapshotWork {
  input.onParse?.(0, 0);
  const pkg = readPkgName(input.path, input.alias);

  return {
    name: input.name,
    path: input.path,
    ...(input.alias ? { alias: input.alias } : {}),
    ...(input.sourceRoot ? { sourceRoot: input.sourceRoot } : {}),
    ...(input.exposes !== undefined ? { exposes: input.exposes } : {}),
    ...(input.federationName ? { federationName: input.federationName } : {}),
    ...(pkg ? { pkg } : {}),
    fileMap: skeletonMap(input.path, fileIds),
    factsMap: {},
    imports: {},
    drafts: {},
    git: emptyGitIssueMaps(input.issue),
    phases: { parseMs: 0, tscMs: 0, blameMs: 0 },
    plan: null,
    quiet: true,
  };
}
