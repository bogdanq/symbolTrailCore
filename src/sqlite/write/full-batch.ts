import type { IndexDb } from "../open";
import { FACT_INDEXES } from "../schema/fact-indexes";
import { publishIndex } from "../publication";
import { withImmediateAsync } from "../tx";
import { pruneCandidateTargets } from "./candidate-targets.ts";
import { pruneFactStrings } from "./fact-dictionary.ts";

export const FULL_WRITE_FILE_INDEX = {
  name: "full_write_fact_file",
  sql: "CREATE INDEX full_write_fact_file ON fact_data(repo, file_id)",
} as const;

export type FullRepoWriteState = {
  repos: Set<string>;
  failure?: { cause: unknown };
};

/** Индексы, статистика и публикация становятся видимы вместе со всей полной загрузкой. */
export async function withFullRepoWriteTransaction<T>(
  db: IndexDb,
  state: FullRepoWriteState,
  run: () => T | Promise<T>,
  onMaintenance?: (ms: number) => void,
): Promise<T> {
  let finishingAt: number | undefined;

  const result = await withImmediateAsync(db, async () => {
    const value = await run();

    if (state.failure) throw state.failure.cause;

    if (state.repos.size > 0) {
      finishingAt = performance.now();

      for (const index of FACT_INDEXES) db.exec(index.sql);

      db.exec(`DROP INDEX ${FULL_WRITE_FILE_INDEX.name}`);
      pruneCandidateTargets(db);
      pruneFactStrings(db);
      db.exec("ANALYZE fact_data");
      publishIndex(db);
    }

    return value;
  });

  if (finishingAt !== undefined)
    onMaintenance?.(performance.now() - finishingAt);

  return result;
}
