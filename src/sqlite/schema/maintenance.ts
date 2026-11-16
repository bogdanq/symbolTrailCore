/** Совместимое обслуживание индексов не меняет версию данных и публикацию. */
import type { IndexDb } from "../open";
import { REPOSITORY_READ_INDEXES } from "./repository.ts";
import { CANDIDATE_TARGET_LIBRARY_INDEX } from "./fact-tables.ts";
import { FACT_LIBRARY_INDEX, FACT_CONTEXT_INDEXES } from "./fact-indexes.ts";
import { DECL_LINE_FILE_INDEX, SHA_POINT_FILE_INDEX } from "./history.ts";

const MAINTENANCE_INDEXES = [
  ...REPOSITORY_READ_INDEXES,
  FACT_LIBRARY_INDEX,
  ...FACT_CONTEXT_INDEXES,
  DECL_LINE_FILE_INDEX,
  SHA_POINT_FILE_INDEX,
  CANDIDATE_TARGET_LIBRARY_INDEX,
];

const LEGACY_CHUNK_SEARCH_SQL = `
  DROP TRIGGER IF EXISTS chunk_ai;
  DROP TRIGGER IF EXISTS chunk_ad;
  DROP TRIGGER IF EXISTS chunk_au;
  DROP TABLE IF EXISTS chunk_fts;
`;

function hasLegacyChunkSearch(db: IndexDb): boolean {
  return (
    db
      .prepare(
        `
    SELECT 1 FROM sqlite_schema
    WHERE (type = 'table' AND name = 'chunk_fts')
       OR (type = 'trigger' AND name IN ('chunk_ai', 'chunk_ad', 'chunk_au'))
    LIMIT 1
  `,
      )
      .get() != null
  );
}

function maintenanceIndexChanges(db: IndexDb) {
  const definitions = db
    .prepare<[], { name: string; sql: string | null }>(
      "SELECT name, sql FROM sqlite_schema WHERE type = 'index'",
    )
    .all();

  const existing = new Map(definitions.map((row) => [row.name, row.sql]));

  return MAINTENANCE_INDEXES.filter(
    (index) =>
      existing.get(index.name)?.replace(/\s+/g, " ").trim() !==
      index.sql.replace(/\s+/g, " ").trim(),
  );
}

export function needsSchemaMaintenance(db: IndexDb): boolean {
  return hasLegacyChunkSearch(db) || maintenanceIndexChanges(db).length > 0;
}

/** Вызывается внутри write-транзакции после повторной проверки версии. */
export function maintainSchema(db: IndexDb): void {
  for (const index of maintenanceIndexChanges(db)) {
    db.exec(`DROP INDEX IF EXISTS ${index.name}`);
    db.exec(index.sql);
    db.exec(`ANALYZE ${index.name}`);
  }

  db.exec(LEGACY_CHUNK_SEARCH_SQL);
}
