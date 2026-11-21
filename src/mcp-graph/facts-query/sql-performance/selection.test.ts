/** Фильтры find ограничивают строки SQL до восстановления фактов. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { IndexDb } from "../../../sqlite/store.ts";
import { runCardTool } from "../../dispatch.ts";
import { withSqlGraph } from "../batch-read/fixture.ts";
import { fact } from "../card/fixture.ts";
import { performanceGraph } from "./fixture.ts";

function observeRows(db: IndexDb) {
  const prepare = db.prepare.bind(db);
  const rows: { sql: string; count: number }[] = [];

  db.prepare = ((sql: string) => {
    const statement = prepare(sql);
    const all = statement.all.bind(statement);

    statement.all = (...parameters: unknown[]) => {
      const result = all(...parameters);
      rows.push({ sql, count: result.length });

      return result;
    };

    return statement;
  }) as typeof db.prepare;

  return rows;
}

it("ограничивает find(name, file) до загрузки совпадений из остальных файлов", async () => {
  const graph = performanceGraph({
    "a.js": [
      fact(
        "a.js",
        "ref",
        "needle",
        1,
      ),
    ],
    "b.js": Array.from({ length: 205 }, (_, index) =>
      fact(
        "b.js",
        "ref",
        "needle",
        index + 1,
      ),
    ),
  });

  await withSqlGraph(graph, async ({ db, index }) => {
    const rows = observeRows(db);
    const args = { queries: [{ name: "needle", file: "a.js", raw: true }] };

    assert.equal(
      await runCardTool(
        index,
        "find",
        args,
      ),
      await runCardTool(
        graph,
        "find",
        args,
      ),
    );

    const selected = rows.find((row) => row.sql.includes("f.name = ?"));

    assert.equal(selected?.count, 1);
  });
});
