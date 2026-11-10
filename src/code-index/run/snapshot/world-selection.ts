/** Выбор конуса репозиториев и фактов для обновления общего мира. */
import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import {
  readFactsMap,
  type IndexDb,
  type RepoWritePlan,
} from "../../../sqlite/store.ts";
import type { SnapshotWork } from "./work.ts";

function neededRepositories(
  works: SnapshotWork[],
  quiet: Record<string, boolean>,
): Set<string> {
  const needed = new Set<string>();

  for (const work of works) {
    if (quiet[work.name]) continue;

    needed.add(work.name);

    for (const node of Object.values(work.fileMap)) {
      for (const edge of node.out) {
        if (edge.repo) {
          needed.add(edge.repo);
        }
      }
    }
  }

  return needed;
}

export function selectWorld(
  works: SnapshotWork[],
  plans: Record<string, RepoWritePlan | null>,
  quiet: Record<string, boolean>,
  db: IndexDb,
) {
  const needed = neededRepositories(works, quiet);

  const seedFacts: Record<string, FactsMap> = {};
  const resolveOnly: Record<string, ReadonlySet<string>> = {};
  const selectedSnapshots: RootSnapshot[] = [];

  for (const work of works) {
    if (!needed.has(work.name)) continue;

    selectedSnapshots.push(work);

    seedFacts[work.name] = work.quiet
      ? readFactsMap(db, work.name)
      : work.factsMap;

    const plan = plans[work.name];

    const selected = quiet[work.name]
      ? []
      : plan
        ? [...plan.files, ...(plan.resolve ?? [])]
        : Object.keys(work.fileMap);

    // После объединения доступен весь конус, включая типы результатов из соседей.
    resolveOnly[work.name] = new Set(selected);
    work.phases.resolveFiles = resolveOnly[work.name].size;
  }

  return { needed, selectedSnapshots, seedFacts, resolveOnly };
}
