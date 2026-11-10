/** Факты снимка и дедупликация библиотечных карточек. */
import {
  libCardKey,
  bindLibCards,
  type FactsMap,
  type LibCard,
} from "../../code-index/fact-graph";
import type { IndexDb } from "../open";
import { FACT_SELECT, type FactSqlRow } from "./fact-row";
import { createFactDecoder } from "./fact-libraries";

function rememberLib(
  card: LibCard,
  libs: LibCard[],
  seen: Map<string, number>,
): number {
  const key = libCardKey(card);
  let index = seen.get(key);

  if (index == null) {
    index = libs.length;
    seen.set(key, index);
    libs.push(card);
  }

  return index;
}

/** Большой список исключений читается через временную таблицу. */
const SKIP_SQL_LIMIT = 500;

function readFactRows(
  db: IndexDb,
  repoName: string,
  skipFiles: readonly string[] | undefined,
  declarationsOnly: boolean,
): FactSqlRow[] {
  const skip = [...new Set(skipFiles?.filter((id) => id.length > 0) ?? [])];
  const role = declarationsOnly ? " AND f.role = 'decl'" : "";
  let rows: FactSqlRow[];

  if (skip.length === 0) {
    rows = db
      .prepare(`${FACT_SELECT} WHERE f.repo = ?${role} ORDER BY f.id`)
      .all(repoName) as FactSqlRow[];
  }

  else if (skip.length <= SKIP_SQL_LIMIT) {
    const marks = skip.map(() => "?").join(", ");

    rows = db
      .prepare(
        `${FACT_SELECT} WHERE f.repo = ?${role} AND f.file NOT IN (${marks}) ORDER BY f.id`,
      )
      .all(repoName, ...skip) as FactSqlRow[];
  }

  else {
    db.exec(
      "CREATE TEMP TABLE IF NOT EXISTS facts_skip (file TEXT PRIMARY KEY)",
    );

    db.exec("DELETE FROM facts_skip");
    const insert = db.prepare("INSERT INTO facts_skip (file) VALUES (?)");

    const fill = db.transaction((ids: readonly string[]) => {
      for (const id of ids) insert.run(id);
    });

    try {
      fill(skip);

      rows = db
        .prepare(
          `${FACT_SELECT}
           LEFT JOIN facts_skip s ON s.file = f.file
           WHERE f.repo = ?${role} AND s.file IS NULL
           ORDER BY f.id`,
        )
        .all(repoName) as FactSqlRow[];
    }

    finally {
      db.exec("DROP TABLE IF EXISTS facts_skip");
    }
  }

  return rows;
}

export function readFacts(
  db: IndexDb,
  repoName: string,
  skipFiles?: readonly string[],
  declarationsOnly = false,
): { factsMap: FactsMap; libs: LibCard[] } {
  const rows = readFactRows(
    db,
    repoName,
    skipFiles,
    declarationsOnly,
  );

  const factsMap: FactsMap = {};
  const libs: LibCard[] = [];
  const seenLib = new Map<string, number>();

  const decode = createFactDecoder(
    db,
    rows,
    (_repo, card) =>
      rememberLib(
        card,
        libs,
        seenLib,
      ),
  );

  for (const row of rows) {
    const fact = decode(row);
    const bucket = factsMap[row.file] ?? { facts: [] };
    bucket.facts.push(fact);
    factsMap[row.file] = bucket;
  }

  bindLibCards(factsMap, libs);

  return { factsMap, libs };
}
