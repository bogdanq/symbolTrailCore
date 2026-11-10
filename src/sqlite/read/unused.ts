/** Неиспользуемые объявления, включая импорты через реэкспорты. */
import type { IndexDb } from "../open";
import type { StoredFactHit } from "../types";
import type { FactSqlRow } from "./fact-row";
import { unusedDeclarationsQuery } from "./unused-query";

/**
 * Для prod-объявления учитываются prod-сайты, для test-объявления — все сайты.
 * Точные витрины раскрывают алиасы по позиции самого узкого объявления.
 * Рекурсивный обход имён остаётся для переходов без сохранённой позиции.
 */
export function sqlUnusedDecls(
  db: IndexDb,
  repo: string,
  fileIds: string[],
  includeTestDecls: boolean,
  graphRepo?: string,
): { hits: StoredFactHit[]; counts: { prod: number; test: number } } {
  if (fileIds.length === 0) return { hits: [], counts: { prod: 0, test: 0 } };

  const placeholders = fileIds.map(() => "?").join(", ");

  const rows = db
    .prepare(unusedDeclarationsQuery(placeholders))
    .all(repo, ...fileIds) as FactSqlRow[];

  const tagRows = db
    .prepare(
      `SELECT id, tag FROM file WHERE repo = ? AND id IN (${placeholders})`,
    )
    .all(repo, ...fileIds) as { id: string; tag: string | null }[];

  const testFiles = new Set<string>();

  for (const row of tagRows) {
    if (row.tag === "test") testFiles.add(row.id);
  }

  const hits: StoredFactHit[] = [];
  let prod = 0;
  let test = 0;

  for (const row of rows) {
    const inTest = testFiles.has(row.file);

    if (inTest) {
      test += 1;

      if (!includeTestDecls) continue;
    }

    else {
      prod += 1;
    }

    const hit: StoredFactHit = {
      file: row.file,
      line: row.line,
      role: row.role,
      name: row.name,
      symbol: row.symbol,
    };

    if (graphRepo) hit.repo = graphRepo;

    hits.push(hit);
  }

  return { hits, counts: { prod, test } };
}
