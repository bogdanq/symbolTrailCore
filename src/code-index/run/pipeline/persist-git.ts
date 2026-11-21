/** Сбор blame параллельно с фактами и завершение git-карты. */
import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import {
  collectBlame,
  emptyGitIssueMaps,
  finishGitMap,
  repoIsGit,
  type BlameCollect,
  type GitIssueMaps,
} from "../../git/build-git.ts";
import type { IssueTemplate } from "../../git/git-types.ts";

function mergeBlame(
  early: BlameCollect,
  extra: BlameCollect,
  ids: string[],
): BlameCollect {
  return {
    blame: { ...early.blame, ...extra.blame },
    commits: { ...early.commits, ...extra.commits },
    blameIds: ids,
  };
}

/** Стартует недостающий blame и возвращает сборку git-map после фактов (tsc идёт параллельно с git). */
export async function startGitWork(
  rootPath: string,
  fileMap: Record<string, Node>,
  blameFiles: string[] | undefined,
  issue: IssueTemplate | undefined,
  options?: {
    git?: GitIssueMaps;
    onBlame?: (done: number, total: number) => void;
    blameEarly?: Promise<BlameCollect>;
    /** Длительность хвоста collectBlame, без ожидания tsc после него. */
    onBlameSpan?: (ms: number) => void;
  },
): Promise<(factsMap: FactsMap) => Promise<GitIssueMaps>> {
  if (options?.git) return async () => options.git as GitIssueMaps;

  if (!(await repoIsGit(rootPath))) return async () => emptyGitIssueMaps(issue);

  const early = options?.blameEarly
    ? await options.blameEarly
    : { blame: {}, commits: {}, blameIds: [] as string[] };

  const have = new Set(early.blameIds);

  const ids: string[] = [];
  const files: { id: string; absPath: string }[] = [];

  for (const id of blameFiles ?? Object.keys(fileMap)) {
    const file = fileMap[id];

    if (!file) continue;

    ids.push(id);

    if (!have.has(id)) files.push({ id, absPath: file.absPath });
  }

  const wanted = new Set(ids);
  let done = early.blameIds.filter((id) => wanted.has(id)).length;
  const total = ids.length;
  options?.onBlame?.(done, total);
  const blameStart = performance.now();

  const extraTask = collectBlame(
    rootPath,
    files,
    () => {
      done += 1;
      options?.onBlame?.(done, total);
    },
  );

  void extraTask.finally(() => {
    options?.onBlameSpan?.(performance.now() - blameStart);
  });

  return async (factsMap) => {
    const extra = await extraTask;

    return finishGitMap(
      fileMap,
      factsMap,
      mergeBlame(
        early,
        extra,
        ids,
      ),
      issue,
    );
  };
}
