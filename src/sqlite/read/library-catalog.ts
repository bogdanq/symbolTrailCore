/** Каталог SQL-среза восстанавливает те же индексы, что и readLibs снимка. */
import { AsyncLocalStorage } from "node:async_hooks";
import {
  libCardKey,
  type Fact,
  type LibCard,
} from "../../code-index/fact-graph";
import { libraryCardFromRow, type LibraryCardSqlRow } from "../library-card";
import type { IndexDb } from "../open";
import { readStatement } from "./statement";
import { StorageValidationError } from "../errors";

export type LibraryReference = (
  repo: string,
  card: LibCard,
) => NonNullable<Fact["lib"]>;

export type RememberLibrary = (repo: string, card: LibCard) => number;

type LibraryIndices = Map<string, Map<string, number>>;

const reads = new AsyncLocalStorage<WeakMap<IndexDb, LibraryIndices>>();

/** Каталог разделяется только внутри одного чтения снимка SQLite. */
export function withLibraryCatalogRead<T>(run: () => T): T {
  if (reads.getStore()) return run();

  return reads.run(new WeakMap(), run);
}

function readLibraryIndices(db: IndexDb, repositories: readonly string[]) {
  const cache = reads.getStore();
  const indices = cache?.get(db) ?? new Map<string, Map<string, number>>();

  const missing = [...new Set(repositories)].filter(
    (repo) => !indices.has(repo),
  );

  if (missing.length === 0) return indices;

  const cards = readStatement(
    db,
    `SELECT repo, pkg, name, signature, version, symbol FROM lib
     WHERE repo IN (SELECT value FROM json_each(?)) ORDER BY repo, id`,
  ).all(JSON.stringify(missing)) as (LibraryCardSqlRow & {
    repo: string;
  })[];

  const loaded = new Map(
    missing.map((repo) => [repo, new Map<string, number>()]),
  );

  for (const card of cards) {
    const byKey = loaded.get(card.repo);

    if (!byKey) {
      throw new StorageValidationError(
        `Unexpected repository in library catalog: ${card.repo}`,
      );
    }

    byKey.set(libCardKey(libraryCardFromRow(card)), byKey.size);
  }

  for (const [repo, byKey] of loaded) indices.set(repo, byKey);

  cache?.set(db, indices);

  return indices;
}

export function createLibraryReference(
  db: IndexDb,
  repositories: readonly string[],
  remember?: RememberLibrary,
): LibraryReference {
  const indices =
    remember || repositories.length === 0
      ? undefined
      : readLibraryIndices(db, repositories);

  return (repo, card) => {
    const index = remember
      ? remember(repo, card)
      : indices?.get(repo)?.get(libCardKey(card));

    return {
      pkg: card.pkg,
      name: card.name,
      ...(index != null ? { i: index } : {}),
    };
  };
}
