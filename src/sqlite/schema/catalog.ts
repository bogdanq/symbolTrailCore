/** Метаданные схемы доступны и до создания прикладных таблиц. */
import type { IndexDb } from "../open";

export function tableExists(db: IndexDb, name: string): boolean {
  return (
    db
      .prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?")
      .get(name) != null
  );
}

export function readSchemaVersion(db: IndexDb): number {
  if (!tableExists(db, "schema_meta")) return 0;

  const row = db
    .prepare<[], { version: number }>("SELECT version FROM schema_meta")
    .get();

  return row?.version ?? 0;
}

export function hasStoredSchema(db: IndexDb): boolean {
  return (
    db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1",
      )
      .get() != null
  );
}
