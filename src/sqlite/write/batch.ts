/** Отложенная статистика группы записей; транзакция и публикация каждого репозитория сохраняются. */
import type { IndexDb } from "../open";
import { withImmediate } from "../tx";

type RepoWriteBatch = { fullWrites: boolean };

const batches = new WeakMap<IndexDb, RepoWriteBatch>();

export function currentRepoWriteBatch(db: IndexDb): RepoWriteBatch | undefined {
  return batches.get(db);
}

/** Вложенная группа использует внешнюю; статистика обновляется и после частичного успеха. */
export async function withRepoWriteBatch<T>(
  db: IndexDb,
  run: () => T | Promise<T>,
  onAnalyze?: (ms: number) => void,
): Promise<T> {
  if (batches.has(db)) return run();

  const batch = { fullWrites: false };
  let failure: { cause: unknown } | undefined;

  batches.set(db, batch);

  try {
    return await run();
  }

  catch (cause) {
    failure = { cause };

    throw cause;
  }

  finally {
    batches.delete(db);

    if (batch.fullWrites) {
      const started = performance.now();

      try {
        withImmediate(db, () => db.exec("ANALYZE fact_data"));
        onAnalyze?.(performance.now() - started);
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
  }
}
