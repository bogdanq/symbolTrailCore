/** Доступность чтения векторов с учётом неприменённых изменений. */
import type { IndexDb } from "./open";
import { vectorExtensionLoaded } from "./connection/vector-extension.ts";
import { tableExists } from "./schema/catalog.ts";

/** Незавершённые изменения скрывают старые векторы до синхронизации. */
export function hasVectorSearch(db: IndexDb): boolean {
  if (!vectorExtensionLoaded(db) || !tableExists(db, "chunk_vec")) return false;

  if (!tableExists(db, "chunk_vec_pending")) return true;

  return db.prepare("SELECT 1 FROM chunk_vec_pending LIMIT 1").get() == null;
}
