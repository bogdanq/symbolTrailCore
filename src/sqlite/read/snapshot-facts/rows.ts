/** Пакеты ограничивают память SQL-строк; фильтр живёт до закрытия курсора. */
import type { IndexDb } from "../../open";
import { FACT_SELECT, type FactSqlRow } from "../fact-row";

const SKIP_SQL_LIMIT = 500;
const FACT_DECODE_BATCH_SIZE = 1024;

function* readWithTemporaryFilter(
  db: IndexDb,
  repoName: string,
  skip: readonly string[],
  role: string,
): Generator<FactSqlRow> {
  db.exec("CREATE TEMP TABLE IF NOT EXISTS facts_skip (file TEXT PRIMARY KEY)");

  try {
    db.exec("DELETE FROM facts_skip");

    const insert = db.prepare<[string]>(
      "INSERT INTO facts_skip (file) VALUES (?)",
    );

    const fill = db.transaction((ids: readonly string[]) => {
      for (const id of ids) insert.run(id);
    });

    fill(skip);

    yield* db
      .prepare<[string], FactSqlRow>(
        `${FACT_SELECT}
         LEFT JOIN facts_skip s ON s.file = f.file
         WHERE f.repo = ?${role} AND s.file IS NULL
         ORDER BY f.id`,
      )
      .iterate(repoName);
  }

  finally {
    db.exec("DROP TABLE IF EXISTS facts_skip");
  }
}

function* readFactRows(
  db: IndexDb,
  repoName: string,
  skipFiles: readonly string[] | undefined,
  declarationsOnly: boolean,
  files?: readonly string[],
): Generator<FactSqlRow> {
  const skip = [...new Set(skipFiles?.filter((id) => id.length > 0) ?? [])];
  const role = declarationsOnly ? " AND f.role = 'decl'" : "";

  if (files) {
    if (files.length === 0) return;

    const exclusion =
      skip.length > 0
        ? " AND f.file NOT IN (SELECT value FROM json_each(?))"
        : "";

    yield* db
      .prepare<string[], FactSqlRow>(
        `
      ${FACT_SELECT} WHERE f.repo = ?${role}
        AND f.file_id IN (
          SELECT id FROM fact_file
          WHERE repo = ? AND file IN (SELECT value FROM json_each(?))
        )${exclusion}
      ORDER BY f.id
    `,
      )
      .iterate(
        repoName,
        repoName,
        JSON.stringify(files),
        ...(skip.length > 0 ? [JSON.stringify(skip)] : []),
      );

    return;
  }

  if (skip.length <= SKIP_SQL_LIMIT) {
    const marks = skip.map(() => "?").join(", ");
    const exclusion = skip.length > 0 ? ` AND f.file NOT IN (${marks})` : "";

    yield* db
      .prepare<string[], FactSqlRow>(
        `${FACT_SELECT} WHERE f.repo = ?${role}${exclusion} ORDER BY f.id`,
      )
      .iterate(repoName, ...skip);

    return;
  }

  yield* readWithTemporaryFilter(
    db,
    repoName,
    skip,
    role,
  );
}

export function* readSnapshotFactBatches(
  db: IndexDb,
  repoName: string,
  skipFiles: readonly string[] | undefined,
  declarationsOnly: boolean,
  files?: readonly string[],
): Generator<readonly FactSqlRow[]> {
  let batch: FactSqlRow[] = [];

  for (const row of readFactRows(
    db,
    repoName,
    skipFiles,
    declarationsOnly,
    files,
  )) {
    batch.push(row);

    if (batch.length < FACT_DECODE_BATCH_SIZE) continue;

    yield batch;
    batch = [];
  }

  if (batch.length > 0) yield batch;
}
