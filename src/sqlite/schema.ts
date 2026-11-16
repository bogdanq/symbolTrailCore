/** Текущая схема index.sqlite; несовместимые базы требуют создания индекса заново. */
import type { IndexDb } from "./open";
import { withImmediate } from "./tx";
import {
  REPOSITORY_SCHEMA_SQL,
  REPOSITORY_READ_INDEXES,
} from "./schema/repository.ts";
import { FACT_TABLES_SQL } from "./schema/fact-tables.ts";
import {
  FACT_INDEXES,
  FACT_LIBRARY_INDEX,
  FACT_CONTEXT_INDEXES,
} from "./schema/fact-indexes.ts";
import { FACT_REFCOUNTS_SQL } from "./schema/fact-refcounts.ts";
import { FACT_VIEW_SQL } from "./schema/fact-view.ts";
import { HISTORY_SCHEMA_SQL, DECL_LINE_FILE_INDEX } from "./schema/history.ts";
import { CHUNK_SCHEMA_SQL } from "./schema/chunks.ts";
import { CACHE_SCHEMA_SQL } from "./schema/cache.ts";

export const SCHEMA_VERSION = 26;

const SCHEMA_SQL = `
CREATE TABLE schema_meta (
  version INTEGER NOT NULL
) STRICT;

${REPOSITORY_SCHEMA_SQL}
${REPOSITORY_READ_INDEXES.map((index) => `${index.sql};`).join("\n")}
${FACT_TABLES_SQL}
${FACT_INDEXES.map((index) => `${index.sql};`).join("\n")}
${FACT_REFCOUNTS_SQL}
${FACT_VIEW_SQL}
${HISTORY_SCHEMA_SQL}
${CHUNK_SCHEMA_SQL}
${CACHE_SCHEMA_SQL}
INSERT INTO schema_meta(version) VALUES (${SCHEMA_VERSION});
`;

export function readSchemaVersion(db: IndexDb): number {
  const table = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_meta'",
    )
    .get();

  if (!table) return 0;

  const row = db.prepare("SELECT version FROM schema_meta").get() as
    { version: number } | undefined;

  return row?.version ?? 0;
}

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

function missingMaintenanceIndexes(db: IndexDb) {
  const indexes = [
    ...REPOSITORY_READ_INDEXES,
    FACT_LIBRARY_INDEX,
    ...FACT_CONTEXT_INDEXES,
    DECL_LINE_FILE_INDEX,
  ];

  const names = db
    .prepare<[], { name: string }>(
      "SELECT name FROM sqlite_schema WHERE type = 'index'",
    )
    .all();

  const existing = new Set(names.map((row) => row.name));

  return indexes.filter((index) => !existing.has(index.name));
}

/** Создаёт базу и совместимо обслуживает вспомогательные индексы текущей схемы. */
export function applySchema(db: IndexDb): void {
  if (
    readSchemaVersion(db) === SCHEMA_VERSION &&
    !hasLegacyChunkSearch(db) &&
    missingMaintenanceIndexes(db).length === 0
  )
    return;

  withImmediate(db, () => {
    const version = readSchemaVersion(db);

    if (version === SCHEMA_VERSION) {
      for (const index of missingMaintenanceIndexes(db)) db.exec(index.sql);

      db.exec(`
        DROP TRIGGER IF EXISTS chunk_ai;
        DROP TRIGGER IF EXISTS chunk_ad;
        DROP TRIGGER IF EXISTS chunk_au;
        DROP TABLE IF EXISTS chunk_fts;
      `);

      return;
    }

    const existing = db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1",
      )
      .get();

    if (version !== 0 || existing) {
      throw new Error(
        `Схема index.sqlite (${version}) несовместима с версией ${SCHEMA_VERSION}. Удалите index.sqlite и повторите filegraph для создания индекса заново.`,
      );
    }

    db.exec(SCHEMA_SQL);
  });
}
