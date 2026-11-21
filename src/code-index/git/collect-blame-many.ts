/** Одна файловая очередь blame всех репозиториев и общий бюджет Git-команд. */
import { mapPool } from "../run/jobs/pool.ts";
import { repoIsGit } from "./build-git.ts";
import {
  blameFile,
  loadCommitBatch,
  type BlameCollect,
} from "./collect-blame.ts";
import {
  addBlameRanges,
  commitBatches,
  createBlameCollection,
  type BlameCollection,
} from "./blame-collection.ts";
import { BlameProfile } from "./blame-profile.ts";
import { gitJobCap } from "./job-pool.ts";

export type BlameInput = {
  name: string;
  gitCwd: string;
  files: readonly { id: string; absPath: string }[];
};

type BlameState = BlameCollection & {
  input: BlameInput;
};

/** Не-Git корни отсутствуют в результате; Git-корни с пустым срезом сохраняются. */
export async function collectBlameMany(
  inputs: readonly BlameInput[],
  onTick?: (repo: string) => void,
  options?: {
    limit?: number;
    /** Один замер репозитория: от первой проверки Git до завершения его последней задачи. */
    onSpan?: (repo: string, ms: number) => void;
  },
): Promise<Map<string, BlameCollect>> {
  const profile = new BlameProfile(options?.onSpan);
  const requested = options?.limit ?? gitJobCap();

  const cap = Number.isFinite(requested)
    ? Math.max(1, Math.floor(requested))
    : 1;

  const gitRoots = await mapPool(
    inputs,
    cap,
    (input) =>
      profile.measure(
        input.name,
        "check",
        () => repoIsGit(input.gitCwd),
      ),
  );

  profile.checkpoint("gitChecksMs");
  const states: BlameState[] = [];

  inputs.forEach((input, index) => {
    if (!gitRoots[index]) return;

    states.push({
      input,
      ...createBlameCollection(input.files),
    });
  });

  const files = states.flatMap((state) =>
    state.input.files.map((file) => ({ state, file })),
  );

  const ranges = await mapPool(
    files,
    cap,
    async ({ state, file }) => {
      const row = await profile.measure(
        state.input.name,
        "blame",
        () => blameFile(state.input.gitCwd, file.absPath),
      );

      onTick?.(state.input.name);

      return row;
    },
  );

  profile.checkpoint("fileBlameMs");

  files.forEach(({ state, file }, index) => {
    addBlameRanges(
      state,
      file.id,
      ranges[index] ?? [],
    );
  });

  const batches = states.flatMap((state) =>
    commitBatches(state.shas).map((shas) => ({ state, shas })),
  );

  profile.checkpoint("rangeAggregationMs");

  const commits = await mapPool(
    batches,
    cap,
    ({ state, shas }) =>
      profile.measure(
        state.input.name,
        "metadata",
        () => loadCommitBatch(state.input.gitCwd, shas),
      ),
  );

  profile.checkpoint("commitMetadataMs");

  batches.forEach(({ state }, index) => {
    Object.assign(state.collected.commits, commits[index]);
  });

  const result = new Map(
    states.map(({ input, collected }) => [input.name, collected]),
  );

  profile.finish({
    repositories: states.length,
    files: files.length,
    limit: cap,
  });

  return result;
}
