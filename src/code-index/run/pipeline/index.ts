/** Единый вход индексации: parse → Git blame → TS resolve → публикация SQLite. */
import { wantBlame } from "../../../cli/args.ts";
import { logEvent } from "../../../cli/log.ts";
import type { RootInput } from "../../file-graph/repo/repo-index.ts";
import { withGitReadSession } from "../../git/read-session.ts";
import { IndexProgress, formatTotalPhase } from "../storage/index-progress.ts";
import {
  prepareIndex,
  writeIndexCatalog,
  type IndexOptions,
  type PreparedIndex,
} from "./input.ts";
import { logPipelineProfile } from "./profile.ts";
import {
  writeIndex,
  prepareIndexPublication,
  disposePublication,
} from "./publish.ts";
import type { StageResults } from "./stages/types.ts";
import { computeStages } from "./compute-stages.ts";
import { withRunSignal } from "../jobs/cancellation.ts";

export function runIndex(
  roots: RootInput[],
  world: string,
  options: IndexOptions = {},
): Promise<void> {
  return withRunSignal(options.signal, () =>
    withGitReadSession(async () => {
      options.signal?.throwIfAborted();
      const started = performance.now();
      const progress = new IndexProgress();
      const blame = options.blame ?? wantBlame();

      const input = prepareIndex(
        roots,
        world,
        options,
        progress,
      );

      const preparedAt = performance.now();

      const { results, times } = await computeStages(
        input,
        progress,
        options,
        blame,
      );

      await publishStages(
        results,
        input,
        progress,
        options,
      );

      const publishedAt = performance.now();
      options.signal?.throwIfAborted();

      if (options.writeCatalog !== false) writeIndexCatalog(input, world);

      const finishedAt = performance.now();

      logPipelineProfile(
        results.parsed.index,
        { roots: input.indexed.length, blame },
        {
          started,
          preparedAt,
          ...times,
          publishedAt,
          finishedAt,
        },
      );

      logEvent(formatTotalPhase(finishedAt - started));
    }),
  );
}

async function publishStages(
  results: StageResults,
  input: PreparedIndex,
  progress: IndexProgress,
  options: IndexOptions,
): Promise<void> {
  const publication = await prepareIndexPublication(
    results,
    input,
    {
      rebuild: options.rebuild,
      signal: options.signal,
    },
  );

  try {
    if (options.beforePublish) await options.beforePublish();

    options.signal?.throwIfAborted();

    // Ошибка любого вычислительного этапа не должна публиковать частичный результат.
    await writeIndex(results, {
      ...input,
      publication,
      progress,
      rebuild: options.rebuild,
      pruneRepos: options.pruneRepos,
      vectors: options.vectors,
      signal: options.signal,
    });
  }

  finally {
    disposePublication(publication);
  }
}

export { runIndex as buildAndWrite };
export { fillVectors, persistRoot } from "./persist.ts";
export type { PersistRootResult } from "./persist.ts";
