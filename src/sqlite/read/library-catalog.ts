/** Каталог SQL-среза восстанавливает те же индексы, что и readLibs снимка. */
import {
  libCardKey,
  type Fact,
  type LibCard,
} from "../../code-index/fact-graph";
import { libraryCardFromRow, type LibraryCardSqlRow } from "../library-card";
import type { IndexDb } from "../open";
import { readStatement } from "./statement";

export type LibraryReference = (
  repo: string,
  card: LibCard,
) => NonNullable<Fact["lib"]>;

export type RememberLibrary = (repo: string, card: LibCard) => number;

function readLibraryIndices(db: IndexDb, repositories: readonly string[]) {
  const cards = readStatement(
    db,
    `SELECT repo, pkg, name, signature, version, symbol FROM lib
     WHERE repo IN (SELECT value FROM json_each(?)) ORDER BY repo, id`,
  ).all(JSON.stringify(repositories)) as (LibraryCardSqlRow & {
    repo: string;
  })[];

  const indices = new Map<string, Map<string, number>>();

  for (const card of cards) {
    const byKey = indices.get(card.repo) ?? new Map<string, number>();
    byKey.set(libCardKey(libraryCardFromRow(card)), byKey.size);
    indices.set(card.repo, byKey);
  }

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
