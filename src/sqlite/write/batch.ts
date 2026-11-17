/** Обычная группа откладывает статистику; полная загрузка публикуется одной транзакцией. */
import type { IndexDb } from "../open";
import { withImmediate } from "../tx";
import { forgetRepo, isolateRepoCache } from "../connection/repo-cache.ts";
import {
  withFullRepoWriteTransaction,
  type FullRepoWriteState,
} from "./full-batch.ts";

type RepoWriteBatch = { fullWrites: boolean; rebuild?: FullRepoWriteState };

const batches = new WeakMap<IndexDb, RepoWriteBatch>();

export function currentRepoWriteBatch(db: IndexDb): RepoWriteBatch | undefined {
  return batches.get(db);
}

/** В обычной группе сохраняются частичные успехи; fullRebuild откатывает всю загрузку. */
export async function withRepoWriteBatch<T>(
  db: IndexDb,
  run: () => T | Promise<T>,
  onMaintenance?: (ms: number) => void,
  options: { fullRebuild?: boolean } = {},
): Promise<T> {
  const existing = batches.get(db);

  if (existing) {
    if (options.fullRebuild && !existing.rebuild) {
      throw new Error(
        "Нельзя начать полную загрузку внутри обычной группы записи",
      );
    }

    return run();
  }

  const rebuild: FullRepoWriteState | undefined = options.fullRebuild
    ? { repos: new Set<string>() }
    : undefined;

  const batch = { fullWrites: false, rebuild };
  const restoreCache = rebuild ? isolateRepoCache(db) : undefined;
  let failure: { cause: unknown } | undefined;
  let maintenanceMs: number | undefined;

  batches.set(db, batch);

  try {
    if (rebuild) {
      return await withFullRepoWriteTransaction(
        db,
        rebuild,
        run,
        (ms) => {
          maintenanceMs = ms;
        },
      );
    }

    return await run();
  }

  catch (cause) {
    failure = { cause };

    throw cause;
  }

  finally {
    batches.delete(db);
    restoreCache?.();

    if (rebuild) {
      for (const repo of rebuild.repos) forgetRepo(db, repo);
    }

    if (batch.fullWrites && !rebuild) {
      const started = performance.now();

      try {
        withImmediate(db, () => db.exec("ANALYZE fact_data"));
        onMaintenance?.(performance.now() - started);
      }

      catch (cause) {
        if (failure) {
          throw Object.assign(
            new Error(
              "Запись репозиториев и обновление статистики завершились ошибками",
            ),
            { cause: failure.cause, analysisError: cause },
          );
        }

        throw cause;
      }
    }

    if (rebuild && maintenanceMs !== undefined) onMaintenance?.(maintenanceMs);
  }
}
