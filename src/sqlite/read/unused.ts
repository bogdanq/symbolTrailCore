/** Неиспользуемые объявления, включая импорты через реэкспорты. */
import type { IndexDb } from "../open";
import type { StoredFactHit } from "../types";
import { unusedDeclarationsQuery } from "./unused-query";

type UnusedDeclarationRow = StoredFactHit & { tag: "test" | null };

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

  const rows = db
    .prepare<[string, string], UnusedDeclarationRow>(unusedDeclarationsQuery())
    .all(repo, JSON.stringify(fileIds));

  const hits: StoredFactHit[] = [];
  let prod = 0;
  let test = 0;

  for (const row of rows) {
    if (row.tag === "test") {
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
