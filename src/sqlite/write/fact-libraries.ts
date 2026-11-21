/** Карточки библиотек и разрешение ссылок фактов без повторного поиска по списку. */
import {
  libCardKey,
  type Fact,
  type LibCard,
} from "../../code-index/fact-graph";
import type { IndexDb } from "../open";
import { libraryCardFromRow, type LibraryCardSqlRow } from "../library-card";
import type { RepoMaps } from "../types";
import type { Writers } from "./writers";

export function loadLibIds(db: IndexDb, repoName: string): Map<string, bigint> {
  const rows = db
    .prepare(
      "SELECT id, pkg, name, signature, version, symbol FROM lib WHERE repo = ?",
    )
    .safeIntegers()
    .all(repoName) as (LibraryCardSqlRow & { id: bigint })[];

  const ids = new Map<string, bigint>();

  for (const row of rows) {
    ids.set(libCardKey(libraryCardFromRow(row)), row.id);
  }

  return ids;
}

export function ensureLibs(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  existing?: ReadonlyMap<string, bigint>,
): Map<string, bigint> {
  const ids = new Map(existing);

  for (const card of maps.libs ?? []) {
    const key = libCardKey(card);

    if (ids.has(key)) continue;

    const info = writers.insertLib.run(
      repoName,
      card.pkg,
      card.name,
      card.signature ?? null,
      card.version ?? null,
      card.symbol ?? null,
    );

    ids.set(key, BigInt(info.lastInsertRowid));
  }

  return ids;
}

function uniqueLibIds(
  libs: readonly LibCard[],
  ids: ReadonlyMap<string, bigint>,
): Map<string, Map<string, bigint | null>> {
  const unique = new Map<string, Map<string, bigint | null>>();

  for (const card of libs) {
    let byName = unique.get(card.pkg);

    if (!byName) {
      byName = new Map();
      unique.set(card.pkg, byName);
    }

    byName.set(
      card.name,
      byName.has(card.name) ? null : (ids.get(libCardKey(card)) ?? null),
    );
  }

  return unique;
}

export function createLibResolver(
  libs: readonly LibCard[],
  ids: ReadonlyMap<string, bigint>,
): (fact: Pick<Fact, "lib">) => bigint | null {
  let unique: Map<string, Map<string, bigint | null>> | undefined;

  return (fact) => {
    const ref = fact.lib;

    if (!ref) return null;

    const atIndex = ref.i != null ? libs[ref.i] : undefined;

    if (atIndex && atIndex.pkg === ref.pkg && atIndex.name === ref.name) {
      return ids.get(libCardKey(atIndex)) ?? null;
    }

    unique ??= uniqueLibIds(libs, ids);

    return unique.get(ref.pkg)?.get(ref.name) ?? null;
  };
}
