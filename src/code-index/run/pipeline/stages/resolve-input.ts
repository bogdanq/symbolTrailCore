/** Подготовка синтаксиса, конуса разрешения и сохранённых фактов для TS-стадии. */
import * as fs from "node:fs";
import type { PreparsedFile } from "../../../fact-graph/builder/build.ts";
import type { FactsMap } from "../../../fact-graph/model/types.ts";
import type {
  RepoIndex,
  RootSnapshot,
} from "../../../file-graph/repo/repo-index.ts";
import { openIndexRead, readFactsMap } from "../../../../sqlite/store.ts";
import { preparsedOf } from "../../snapshot/run.ts";

function resolveFileIds(
  index: RepoIndex,
  snapshot: RootSnapshot,
): ReadonlySet<string> {
  if (index.quiet[snapshot.name]) return new Set();

  const plan = index.plans[snapshot.name];

  if (!plan) return new Set(Object.keys(snapshot.fileMap));

  const ids = new Set(plan.files);

  for (const id of plan.resolve ?? []) ids.add(id);

  return ids;
}

/** Читает только seed вне текущего разбора; fact-graph не открывает БД. */
function loadSeedFacts(
  index: RepoIndex,
  preparsed: Record<string, Map<string, PreparsedFile>>,
  dbPath: string,
): Record<string, FactsMap> {
  const db = openIndexRead(dbPath);
  const seedFacts: Record<string, FactsMap> = {};

  try {
    for (const snapshot of index.snapshots) {
      const parsed = preparsed[snapshot.name];

      if (!parsed) continue;

      seedFacts[snapshot.name] = readFactsMap(
        db,
        snapshot.name,
        {
          skipFiles: [...parsed.keys()],
          declarationsOnly: index.quiet[snapshot.name] === true,
        },
      );
    }
  }

  finally {
    db.close();
  }

  return seedFacts;
}

export function prepareResolveInputs(
  index: RepoIndex,
  dbPath: string,
  rebuild: boolean,
) {
  const preparsed: Record<string, Map<string, PreparsedFile>> = {};
  const resolveOnly: Record<string, ReadonlySet<string>> = {};

  for (const [name, parsed] of Object.entries(index.parsed)) {
    preparsed[name] = preparsedOf(parsed);
  }

  for (const snapshot of index.snapshots) {
    resolveOnly[snapshot.name] = resolveFileIds(index, snapshot);
  }

  const seedFacts =
    !rebuild && fs.existsSync(dbPath)
      ? loadSeedFacts(
          index,
          preparsed,
          dbPath,
        )
      : undefined;

  return { preparsed, resolveOnly, seedFacts };
}
