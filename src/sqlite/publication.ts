/** Publication id changes inside the same writer transaction as its data. */
import { randomUUID } from "node:crypto";
import type { IndexDb } from "./open";

export function readPublication(db: IndexDb): string | undefined {
  const row = db
    .prepare("SELECT revision FROM index_publication WHERE singleton = 1")
    .get() as { revision: string | null } | undefined;
  return row?.revision ?? undefined;
}

export function publishIndex(db: IndexDb): void {
  db.prepare("UPDATE index_publication SET revision = ? WHERE singleton = 1").run(
    randomUUID(),
  );
}
