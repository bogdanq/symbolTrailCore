/** Параллельный сбор blame и завершение Git-слоя полного снимка. */
import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import {
  buildGitMap,
  collectBlame,
  emptyGitIssueMaps,
  finishGitMap,
  type BlameCollect,
  type GitIssueMaps,
} from "../../git/build-git.ts";
import type { IssueTemplate } from "../../git/git-types.ts";
import { filesOf } from "./work.ts";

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

/** Длительность самого promise, без ожидания после него. */
export function trackSpan<T>(
  work: Promise<T>,
  add: (ms: number) => void,
): Promise<T> {
  const start = performance.now();

  return work.finally(() => {
    add(performance.now() - start);
  });
}

/** Добирает id из plan.blame, которых нет в раннем git-diff, пока tsc ещё не начался. */
export async function startRestBlame(
  input: { path: string; onBlame?: (done: number, total: number) => void },
  fileMap: Record<string, Node>,
  blameEarly: Promise<BlameCollect>,
  blameIds: string[],
): Promise<{
  early: BlameCollect;
  extra: Promise<BlameCollect>;
  ids: string[];
}> {
  const early = await blameEarly;

  const have = new Set(early.blameIds);
  const wanted = new Set<string>();
  const ids: string[] = [];
  const missing: string[] = [];

  for (const id of blameIds) {
    if (!fileMap[id]) continue;

    ids.push(id);
    wanted.add(id);

    if (!have.has(id)) missing.push(id);
  }

  let done = 0;

  for (const id of early.blameIds) {
    if (wanted.has(id)) done += 1;
  }

  const total = ids.length;

  input.onBlame?.(done, total);

  const extra = collectBlame(
    input.path,
    filesOf(fileMap, missing),
    () => {
      done += 1;
      input.onBlame?.(done, total);
    },
  );

  return { early, extra, ids };
}

export async function finishSnapshotGit(
  input: {
    path: string;
    issue?: IssueTemplate;
    onBlame?: (done: number, total: number) => void;
  },
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  gitRepo: boolean,
  partial?: {
    early: BlameCollect;
    extra: Promise<BlameCollect>;
    ids: string[];
  },
): Promise<GitIssueMaps> {
  if (!gitRepo) return emptyGitIssueMaps(input.issue);

  if (!partial) {
    return buildGitMap({
      fileMap,
      factsMap,
      gitCwd: input.path,
      ...(input.issue ? { issue: input.issue } : {}),
      ...(input.onBlame ? { onBlame: input.onBlame } : {}),
    });
  }

  const extra = await partial.extra;

  return finishGitMap(
    fileMap,
    factsMap,
    mergeBlame(
      partial.early,
      extra,
      partial.ids,
    ),
    input.issue,
  );
}
