/** Нормализация непересекающихся слоёв инкрементальной записи. */
import type { RepoMaps, RepoWritePlan } from "../types";
import { uniqueIds } from "./plan";

export function selectedLayers(maps: RepoMaps, plan: RepoWritePlan) {
  const replace = uniqueIds(plan.files).filter((id) => maps.fileMap[id]);

  const replaceSet = new Set(replace);

  const resolveOnly = uniqueIds(plan.resolve ?? []).filter(
    (id) => !replaceSet.has(id) && maps.fileMap[id],
  );

  const stampOnly = uniqueIds(plan.stamps ?? []).filter(
    (id) => !replaceSet.has(id) && maps.fileMap[id],
  );

  const edgeOnly = uniqueIds(plan.edges).filter(
    (id) => !replaceSet.has(id) && maps.fileMap[id],
  );

  const exportOnly = uniqueIds(plan.exports).filter(
    (id) => !replaceSet.has(id) && maps.fileMap[id],
  );

  const blameOnly = uniqueIds(plan.blame).filter((id) => maps.fileMap[id]);

  return { replace, resolveOnly, stampOnly, edgeOnly, exportOnly, blameOnly };
}
