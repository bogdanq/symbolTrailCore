import type { FactsMap } from "../../../fact-graph/model/types.ts";
import type { Node } from "../../../file-graph/types.ts";
import {
  collectBlame,
  repoIsGit,
  type BlameCollect,
} from "../../../git/build-git.ts";
import { blameDirtyIds } from "../../../git/git-dirty.ts";
import type { RepoWritePlan } from "../../../../sqlite/store.ts";
import { finishSnapshotGit, startRestBlame, trackSpan } from "../git.ts";
import type { SnapshotStored } from "../stored.ts";
import { filesOf, type SnapshotInput } from "../work.ts";

type PartialBlame = Awaited<ReturnType<typeof startRestBlame>>;

/** Локальные счётчики одного обхода обновляются по завершению соответствующих promise. */
export type WalkBlame = {
  gitRepo: boolean;
  dirty: string[] | "all" | undefined;
  early?: Promise<BlameCollect>;
  earlyMs: number;
  totalMs: number;
};

export async function startWalkBlame(
  input: SnapshotInput,
  skeleton: Record<string, Node>,
  stored: SnapshotStored | undefined,
): Promise<WalkBlame> {
  const head = stored?.prev.headSha;
  const gitRepo = await repoIsGit(input.path);

  const dirty =
    stored && head && gitRepo
      ? await blameDirtyIds(
          input.path,
          head,
          skeleton,
          stored.storedBlame,
        )
      : undefined;

  const state: WalkBlame = { gitRepo, dirty, earlyMs: 0, totalMs: 0 };

  if (dirty == null) return state;

  const earlyIds = Array.isArray(dirty) ? dirty : [];
  let done = 0;

  state.early = trackSpan(
    collectBlame(
      input.path,
      filesOf(skeleton, earlyIds),
      () => {
        done += 1;
        input.onBlame?.(done, Math.max(earlyIds.length, done));
      },
    ),
    (ms) => {
      state.earlyMs = ms;
    },
  );

  return state;
}

export async function extendWalkBlame(
  input: SnapshotInput,
  fileMap: Record<string, Node>,
  selection: { full: boolean; plan: RepoWritePlan | null },
  state: WalkBlame,
): Promise<PartialBlame | undefined> {
  const { full, plan } = selection;

  if (full || !state.early || !plan) return undefined;

  const partial = await startRestBlame(
    input,
    fileMap,
    state.early,
    plan.blame,
  );

  state.totalMs += state.earlyMs;

  return {
    ...partial,
    extra: trackSpan(partial.extra, (ms) => {
      state.totalMs += ms;
    }),
  };
}

export async function finishWalkGit(
  input: SnapshotInput,
  graph: {
    fileMap: Record<string, Node>;
    factsMap: FactsMap;
    partial: PartialBlame | undefined;
  },
  state: WalkBlame,
) {
  const start = performance.now();

  const git = await finishSnapshotGit(
    input,
    graph.fileMap,
    graph.factsMap,
    state.gitRepo,
    graph.partial,
  );

  if (!graph.partial) state.totalMs = performance.now() - start;

  return git;
}
