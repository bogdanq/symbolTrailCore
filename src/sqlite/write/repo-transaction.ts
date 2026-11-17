import type { IndexDb } from "../open";
import { forgetRepo } from "../connection/repo-cache.ts";
import { withImmediate } from "../tx";
import { publishIndex } from "../publication";
import { flushVectorChanges } from "./vectors.ts";
import { FACT_INDEXES } from "../schema/fact-indexes";
import { prepareWriters, type Writers } from "./writers";
import { deferFactReferences } from "./fact-references";
import { pruneCandidateTargets } from "./candidate-targets";
import { pruneFactStrings } from "./fact-dictionary";
import { currentRepoWriteBatch } from "./batch.ts";
import { FULL_WRITE_FILE_INDEX } from "./full-batch.ts";

type WriteOptions = { full: boolean; deferAnalyze: boolean };

export function withRepoWriteTransaction(
  db: IndexDb,
  repo: string,
  options: WriteOptions,
  run: (writers: Writers) => void,
): void {
  const rebuild = currentRepoWriteBatch(db)?.rebuild;

  const write = () => {
    const fresh =
      !rebuild &&
      options.full &&
      !db.prepare("SELECT 1 FROM repo LIMIT 1").get();

    const references = options.full ? deferFactReferences(db) : undefined;
    const writers = prepareWriters(db, references);

    // Каскадное удаление старых файлов использует индекс FK во время полной загрузки.
    if (rebuild?.repos.size === 0) db.exec(FULL_WRITE_FILE_INDEX.sql);

    // Читатель увидит восстановленные индексы вместе с публикацией.
    if (fresh || rebuild?.repos.size === 0) {
      for (const index of FACT_INDEXES) db.exec(`DROP INDEX ${index.name}`);
    }

    rebuild?.repos.add(repo);
    run(writers);
    flushVectorChanges(db);
    references?.finish();

    if (fresh) {
      for (const index of FACT_INDEXES) db.exec(index.sql);
    }

    if (!rebuild) {
      pruneCandidateTargets(db);
      pruneFactStrings(db);

      if (options.full && !options.deferAnalyze) db.exec("ANALYZE fact_data");

      publishIndex(db);
    }

    forgetRepo(db, repo);
  };

  if (rebuild) {
    try {
      if (rebuild.failure) throw rebuild.failure.cause;

      if (!options.full) {
        throw new Error("Группа полной записи не принимает выборочный план");
      }

      write();
    }

    catch (cause) {
      rebuild.failure ??= { cause };

      throw cause;
    }
  }

  else withImmediate(db, write);
}
