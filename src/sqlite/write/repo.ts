/** Транзакционный сценарий полной и инкрементальной записи репозитория. */
import type { IndexDb } from "../open";
import { assertOpenPath } from "../connection/repo-cache.ts";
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
} from "./plan";

export { writeChunkVectors } from "./vectors.ts";

export function writeRepo(
  db: IndexDb,
  repoName: string,
  maps: RepoMaps,
  meta: RepoWriteMeta,
  plan?: RepoWritePlan | null,
): void {
  assertOpenPath(db);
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

      writers.saveConfiguration.run(repoName, configuration);
    },
  );

  if (plan == null && batch) batch.fullWrites = true;
}
