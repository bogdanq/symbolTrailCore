import * as path from "node:path";
import type { IndexDb } from "../open.ts";
import { withImmediate } from "../tx.ts";

/** Сортировка по префиксу оставляет потомков рядом с родительским каталогом. */
function invalidationPaths(paths: readonly string[]) {
  const resolved = [...new Set(paths.map((file) => path.resolve(file)))];

  const ranges = resolved
    .map((absolute) => ({
      absolute,
      prefix: absolute.endsWith(path.sep) ? absolute : `${absolute}${path.sep}`,
    }))
    .sort((a, b) => (a.prefix < b.prefix ? -1 : a.prefix > b.prefix ? 1 : 0));

  let covered: string | undefined;

  return ranges.filter((range) => {
    if (covered && range.prefix.startsWith(covered)) return false;

    covered = range.prefix;

    return true;
  });
}

/** Сбрасывает хеши уведомлённых файлов: запись могла опередить разобранные байты. */
export function invalidateSourceStamps(
  db: IndexDb,
  paths: readonly string[],
): void {
  if (paths.length === 0) return;

  const ranges = invalidationPaths(paths);

  const reset = db.prepare(`
    UPDATE file SET content_hash = NULL, size = NULL, mtime_ns = NULL
    WHERE abs_path = ? OR (abs_path >= ? AND abs_path < ?)
  `);

  withImmediate(db, () => {
    for (const { absolute, prefix } of ranges) {
      const upper =
        prefix.slice(0, -1) + String.fromCharCode(path.sep.charCodeAt(0) + 1);

      reset.run(
        absolute,
        prefix,
        upper,
      );
    }
  });
}
