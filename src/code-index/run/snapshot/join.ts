/** Кросс-репо рёбра и origin.repo после процессов снимков. */
import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { LanguagePack } from "../../lang/index.ts";
import {
  addCrossRepoEdges,
  type RootSnapshot,
} from "../../file-graph/repo/repo-index.ts";
import type { SnapshotWork } from "./work.ts";
import { buildFactsMaps } from "../../fact-graph/builder/build.ts";
import { bindLibCards } from "../../fact-graph/libraries/cards.ts";
import { prepareWorldRefresh } from "./world-refresh.ts";
import { trackWorldTypes, type WorldTypesListener } from "./world-progress.ts";
import type { IndexDb } from "../../../sqlite/store.ts";

export function stampCrossRepoOnWorks(
  works: SnapshotWork[],
  packs: LanguagePack[],
  loadFacts?: (name: string) => FactsMap,
  db?: IndexDb,
  onTypes?: WorldTypesListener,
): void {
  for (const work of works) {
    if (work.libs) bindLibCards(work.factsMap, work.libs);
  }

  if (db) {
    refreshWorld(
      works,
      packs,
      db,
      onTypes,
    );

    return;
  }

  const snapshots: RootSnapshot[] = works;
  const worksByName = new Map<string, SnapshotWork>();
  const importsByRepo: Record<string, SnapshotWork["imports"]> = {};
  const catalog: Record<string, FactsMap> = {};
  const resolveOnly: Record<string, ReadonlySet<string>> = {};
  const needed = new Set<string>();

  for (const work of works) {
    worksByName.set(work.name, work);
    importsByRepo[work.name] = work.imports;
    catalog[work.name] = work.factsMap;
  }

  addCrossRepoEdges(
    snapshots,
    packs,
    importsByRepo,
  );

  for (const work of works) {
    const selected = new Set<string>();

    resolveOnly[work.name] = selected;
    work.phases.resolveFiles = 0;

    if (work.quiet) continue;

    const selectedFiles = work.plan
      ? [...work.plan.files, ...(work.plan.resolve ?? [])]
      : Object.keys(work.fileMap);

    for (const fileId of selectedFiles) selected.add(fileId);

    for (const fileId of Object.keys(work.drafts)) {
      const node = work.fileMap[fileId];

      if (!node) continue;

      for (const edge of node.out) {
        if (!edge.repo || edge.repo === work.name) continue;

        needed.add(edge.repo);
      }
    }

    work.phases.resolveFiles = selected.size;
  }

  if (loadFacts) {
    for (const name of needed) {
      const work = worksByName.get(name);

      if (!work?.quiet || Object.keys(work.factsMap).length > 0) continue;

      work.factsMap = loadFacts(name);
      catalog[name] = work.factsMap;
    }
  }

  const facts = buildFactsMaps(snapshots, {
    seedFacts: catalog,
    resolveOnly,
    onTypes: trackWorldTypes(works, onTypes),
  });

  for (const work of works) work.factsMap = facts[work.name] ?? work.factsMap;
}

function refreshWorld(
  works: SnapshotWork[],
  packs: LanguagePack[],
  db: IndexDb,
  onTypes?: WorldTypesListener,
): void {
  const refresh = prepareWorldRefresh(
    works,
    packs,
    db,
    onTypes,
  );

  if (refresh)
    refresh.apply(buildFactsMaps(refresh.snapshots, refresh.options));
}
