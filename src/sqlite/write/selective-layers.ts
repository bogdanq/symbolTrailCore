/** Применение изменений рёбер, экспортов, blame и меток без замены синтаксиса. */
import type { RepoMaps } from "../types";
import type { Writers } from "./writers";
import { rewriteEdgesOnly, rewriteExportsOnly, writeStamps } from "./files";
import { rewriteBlameOnly } from "./history";
import type { selectedLayers } from "./selective-plan.ts";

export function writeUnchangedLayers(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  layers: ReturnType<typeof selectedLayers>,
): void {
  const { edgeOnly, exportOnly, blameOnly, stampOnly } = layers;

  if (edgeOnly.length > 0)
    rewriteEdgesOnly(
      writers,
      repoName,
      maps,
      edgeOnly,
    );

  if (exportOnly.length > 0)
    rewriteExportsOnly(
      writers,
      repoName,
      maps,
      exportOnly,
    );

  if (blameOnly.length > 0) {
    rewriteBlameOnly(
      writers,
      repoName,
      maps,
      blameOnly,
    );
  }

  if (stampOnly.length > 0)
    writeStamps(
      writers,
      repoName,
      maps,
      stampOnly,
    );
}
