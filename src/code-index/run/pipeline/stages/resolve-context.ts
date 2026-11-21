/** Неизменённые файлы дают только объявления и компактные места присваиваний. */
import type { RepoIndex } from "../../../file-graph/repo/repo-index.ts";
import {
  openIndexRead,
  readFactsMap,
  readWriteSites,
} from "../../../../sqlite/store.ts";
import type { SemanticReadContext } from "../../resolve/protocol.ts";
import type { FactsMap } from "../../../fact-graph/model/types.ts";
import { freezeStoredDeclarations } from "../../resolve/immutable-context.ts";

/** После TS прежние объявления нужны только для обновляемых диапазонов истории. */
export function publicationDeclarations(
  index: RepoIndex,
  context?: SemanticReadContext,
): Record<string, FactsMap> | undefined {
  if (!context) return undefined;

  const declarations: [string, FactsMap][] = [];

  for (const snapshot of index.snapshots) {
    const files: FactsMap = {};

    for (const id of index.plans[snapshot.name]?.blame ?? []) {
      const group = context.declarations[snapshot.name]?.[id];

      if (group) files[id] = group;
    }

    if (Object.keys(files).length > 0)
      declarations.push([snapshot.name, files]);
  }

  return Object.fromEntries(declarations);
}

export function loadResolveContext(
  index: RepoIndex,
  resolveOnly: Readonly<Record<string, ReadonlySet<string>>>,
  dbPath: string,
): SemanticReadContext {
  const context: SemanticReadContext = {
    declarations: Object.fromEntries(
      index.snapshots.map((snapshot) => [snapshot.name, {}]),
    ),
    writeSites: new Map(),
  };

  const db = openIndexRead(dbPath);

  const semanticWork = Object.values(resolveOnly).some(
    (files) => files.size > 0,
  );

  try {
    for (const snapshot of index.snapshots) {
      const selected = resolveOnly[snapshot.name];

      const files = semanticWork
        ? Object.keys(snapshot.fileMap).filter((id) => !selected?.has(id))
        : (index.plans[snapshot.name]?.blame ?? []);

      if (files.length === 0) continue;

      const declarations = readFactsMap(
        db,
        snapshot.name,
        {
          files,
          declarationsOnly: true,
        },
      );

      context.declarations[snapshot.name] =
        freezeStoredDeclarations(declarations);

      if (!semanticWork) continue;

      for (const row of readWriteSites(
        db,
        snapshot.name,
        files,
      )) {
        const file = snapshot.fileMap[row.file];

        if (!file) continue;

        const sites = context.writeSites.get(row.name) ?? [];

        sites.push({
          file: file.absPath,
          ...(row.position != null ? { position: row.position } : {}),
        });

        context.writeSites.set(row.name, sites);
      }
    }
  }

  finally {
    db.close();
  }

  return context;
}
