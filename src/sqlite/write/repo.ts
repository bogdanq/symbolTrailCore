/** Транзакционный сценарий полной и инкрементальной записи репозитория. */
import { assertOpenPath, type IndexDb } from "../open";
import type { RepoMaps, RepoWriteMeta, RepoWritePlan } from "../types";
import { resolutionInputs } from "../../code-index/file-graph/watch";
import { withRepoWriteTransaction } from "./repo-transaction";
import { writeFull } from "./full.ts";
import { writeParsedFiles } from "./parse.ts";
import { writeSelective } from "./selective";
import { currentRepoWriteBatch } from "./batch";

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

  withRepoWriteTransaction(
    db,
    repoName,
    { full, deferAnalyze: batch != null },
    (writers) => {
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
    },
  );

  if (plan == null && batch) batch.fullWrites = true;
}
