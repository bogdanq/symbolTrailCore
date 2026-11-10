/** Транзакционный сценарий полной и инкрементальной записи репозитория. */
import { assertOpenPath, forgetRepo, type IndexDb } from "../open";
import type { RepoMaps, RepoWriteMeta, RepoWritePlan } from "../types";
import { withImmediate } from "../tx";
import { publishIndex } from "../publication";
import { flushVectorChanges } from "../vec";
import { resolutionInputs } from "../../code-index/file-graph/watch";
import { prepareWriters } from "./writers";
import { writeFull } from "./full.ts";
import { writeParsedFiles } from "./parse.ts";
import { writeSelective } from "./selective";
import { currentRepoWriteBatch } from "./batch";
import { FACT_INDEXES } from "../schema/fact-indexes.ts";
import { pruneFactStrings } from "./fact-dictionary.ts";
import { deferFactReferences } from "./fact-references.ts";
import { pruneCandidateTargets } from "./candidate-targets";

export {
  contentHashOf,
  fileStampOf,
  scanContentChange,
  headShaOf,
  updateHeadSha,
  outEdgesChanged,
  planRepoWrite,
  type ContentScan,
} from "./plan";

export { writeChunkVectors } from "./chunks";

export function writeRepo(
  db: IndexDb,
  repoName: string,
  maps: RepoMaps,
  meta: RepoWriteMeta,
  plan?: RepoWritePlan | null,
): void {
  assertOpenPath(db, repoName);
  const batch = currentRepoWriteBatch(db);
  const full = plan == null;

  const configuration = JSON.stringify(
    meta.configuration ??
      resolutionInputs(
        meta.root,
        meta.alias,
        meta.sourceRoot,
        meta.exposes,
        meta.federationName,
      ),
  );

  withImmediate(db, () => {
    const fresh = full && !db.prepare("SELECT 1 FROM repo LIMIT 1").get();

    const references = full ? deferFactReferences(db) : undefined;
    const writers = prepareWriters(db, references);

    // Читатель увидит готовые индексы вместе с публикацией одной транзакции.
    if (fresh) {
      for (const index of FACT_INDEXES) db.exec(`DROP INDEX ${index.name}`);
    }

    if (plan == null) {
      writeFull(
        writers,
        repoName,
        maps,
        meta,
      );
    }

    else {
      writeSelective(
        db,
        writers,
        repoName,
        maps,
        meta,
        plan,
      );
    }

    writeParsedFiles(
      db,
      repoName,
      maps,
      plan == null ? Object.keys(maps.fileMap) : plan.files,
    );

    db.prepare(
      "INSERT INTO repo_watch(repo, configuration) VALUES (?, ?) ON CONFLICT(repo) DO UPDATE SET configuration = excluded.configuration",
    ).run(repoName, configuration);

    flushVectorChanges(db);
    references?.finish();

    if (fresh) {
      for (const index of FACT_INDEXES) db.exec(index.sql);
    }

    pruneCandidateTargets(db);
    pruneFactStrings(db);

    if (plan == null && !batch) db.exec("ANALYZE fact_data");

    publishIndex(db);
    forgetRepo(db, repoName);
  });

  if (plan == null && batch) batch.fullWrites = true;
}
