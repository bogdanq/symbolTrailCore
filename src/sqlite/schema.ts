/** Создание текущей схемы и совместимое обслуживание существующей базы. */
import type { IndexDb } from "./open";
import { withImmediate } from "./tx";
import { SCHEMA_SQL, SCHEMA_VERSION } from "./schema/definition.ts";
import { readSchemaVersion, hasStoredSchema } from "./schema/catalog.ts";
import {
  maintainSchema,
  needsSchemaMaintenance,
} from "./schema/maintenance.ts";

export { SCHEMA_VERSION } from "./schema/definition.ts";
export { readSchemaVersion } from "./schema/catalog.ts";

export function applySchema(db: IndexDb): void {
  if (readSchemaVersion(db) === SCHEMA_VERSION && !needsSchemaMaintenance(db))
    return;

  withImmediate(db, () => {
    const version = readSchemaVersion(db);

    if (version === SCHEMA_VERSION) {
      maintainSchema(db);

      return;
    }

    if (version !== 0 || hasStoredSchema(db)) {
      throw new Error(
        `Схема index.sqlite (${version}) несовместима с версией ${SCHEMA_VERSION}. Удалите index.sqlite и повторите filegraph для создания индекса заново.`,
      );
    }

    db.exec(SCHEMA_SQL);
  });
}
