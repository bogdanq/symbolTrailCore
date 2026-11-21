/** Общий отбор сохраняет порядок снимков и файлов, не создавая второй список корпуса. */
import type { PreparedFactsMaps } from "../../../fact-graph/builder/prepare.ts";
import { libCards } from "../../../fact-graph/libraries/cards.ts";
import type { RootSnapshot } from "../../../file-graph/repo/repo-index.ts";
import type { SemanticTask } from "../task.ts";

export function* selectedFiles(
  snapshots: readonly RootSnapshot[],
  prepared: PreparedFactsMaps,
) {
  for (const snapshot of snapshots) {
    const name = snapshot.name;
    const selected = prepared.extractBySnap.get(name);
    const factsMap = prepared.catalog[name];
    const cards = libCards(factsMap);

    for (const [fileId, group] of Object.entries(factsMap)) {
      if (selected && !selected.has(fileId)) continue;

      yield {
        name,
        fileId,
        facts: group.facts,
        cards,
        imports: prepared.importedBySnap.get(name)?.get(fileId),
        scopes: prepared.scopesBySnap.get(name)?.get(fileId),
      };
    }
  }
}

export function compareJobs(left: SemanticTask, right: SemanticTask): number {
  return left.name.localeCompare(right.name) || left.seq - right.seq;
}
