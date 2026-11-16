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

type WriteOptions = { full: boolean; deferAnalyze: boolean };

export function withRepoWriteTransaction(
  db: IndexDb,
  repo: string,
  options: WriteOptions,
  run: (writers: Writers) => void,
): void {
  withImmediate(db, () => {
    const fresh =
      options.full && !db.prepare("SELECT 1 FROM repo LIMIT 1").get();

    const references = options.full ? deferFactReferences(db) : undefined;
    const writers = prepareWriters(db, references);

    // Читатель увидит восстановленные индексы вместе с публикацией.
    if (fresh) {
      for (const index of FACT_INDEXES) db.exec(`DROP INDEX ${index.name}`);
    }

    run(writers);
    flushVectorChanges(db);
    references?.finish();

    if (fresh) {
      for (const index of FACT_INDEXES) db.exec(index.sql);
    }

    pruneCandidateTargets(db);
    pruneFactStrings(db);

    if (options.full && !options.deferAnalyze) db.exec("ANALYZE fact_data");

    publishIndex(db);
    forgetRepo(db, repo);
  });
}
