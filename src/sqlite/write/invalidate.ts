import * as path from "node:path";
import type { IndexDb } from "../open.ts";
import { withImmediate } from "../tx.ts";

/** Сбрасывает хеши уведомлённых файлов: запись могла опередить разобранные байты. */
export function invalidateSourceStamps(db: IndexDb, paths: readonly string[]): void {
  if (paths.length === 0) return;

  const reset = db.prepare(`
    UPDATE file SET content_hash = NULL, size = NULL, mtime_ns = NULL
    WHERE abs_path = ? OR substr(abs_path, 1, length(?)) = ?
  `);

  withImmediate(db, () => {
    for (const file of new Set(paths)) {
      const absolute = path.resolve(file);
      const prefix = absolute.endsWith(path.sep) ? absolute : `${absolute}${path.sep}`;

      reset.run(absolute, prefix, prefix);
    }
  });
}
