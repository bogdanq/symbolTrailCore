/** Применение отдельных слоёв инкрементального плана в транзакции вызывающего. */
import type { IndexDb } from "../open";
import type { RepoMaps, RepoWriteMeta, RepoWritePlan } from "../types";
import type { Writers } from "./writers";
import { writeRepoRow } from "./files";
import { ensureLibs, loadLibIds, rewriteResolutionOnly } from "./facts";
import { replaceFileLayers } from "./selective-files.ts";
import { selectedLayers } from "./selective-plan.ts";
import { deleteMissingHistory } from "./selective-history.ts";
import { writeUnchangedLayers } from "./selective-layers.ts";

export function writeSelective(
  db: IndexDb,
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  meta: RepoWriteMeta,
  plan: RepoWritePlan,
): void {
  writeRepoRow(
    writers,
    repoName,
    meta,
    "upsert",
    maps.source,
  );

  const gone = deleteMissingHistory(
    db,
    writers,
    repoName,
    maps,
  );

  const layers = selectedLayers(maps, plan);
  const { replace, resolveOnly } = layers;

  let libIds = loadLibIds(db, repoName);

  if (replace.length > 0 || resolveOnly.length > 0) {
    libIds = ensureLibs(
      writers,
      repoName,
      maps,
      libIds,
    );
  }

  if (replace.length > 0) {
    replaceFileLayers(
      writers,
      repoName,
      maps,
      replace,
      libIds,
    );
  }

  if (resolveOnly.length > 0) {
    rewriteResolutionOnly(
      writers,
      repoName,
      maps,
      resolveOnly,
      libIds,
    );
  }

  writeUnchangedLayers(
    writers,
    repoName,
    maps,
    layers,
  );

  if (gone.length > 0 || replace.length > 0 || resolveOnly.length > 0) {
    writers.gcLibs.run(repoName, repoName);
  }
}
