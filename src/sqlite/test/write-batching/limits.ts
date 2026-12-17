/** Замер размера фактических пакетов и соблюдения лимита параметров SQLite. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  readPublication,
  sqlFactsOfFile,
  writeRepo,
  type IndexDb,
} from "../../store.ts";
import { FACT_INSERT_COLUMNS } from "../../write/statements/facts.ts";
import { batchFixture, FILE, META, PLAN } from "./fixture.ts";

const EXPECTED_BATCH_ROWS = 128;
const LARGE_FIXTURE_ROWS = 137;
const VARIABLE_LIMIT = 999;
const FACT_WIDTH = FACT_INSERT_COLUMNS.length;

function observeBatches(db: IndexDb, limit?: "configured" | "fallback") {
  const prepare = db.prepare.bind(db);
  const sizes: number[] = [];

  db.prepare = ((sql: string) => {
    if (limit && sql.includes("FROM pragma_compile_options")) {
      const where = limit === "fallback" ? " WHERE 0" : "";

      return prepare(
        `SELECT 'MAX_VARIABLE_NUMBER=${VARIABLE_LIMIT}' AS compile_options${where}`,
      );
    }

    const statement = prepare(sql);

    if (!/^INSERT INTO (fact_data|decl|fact_target_candidates)\b/.test(sql))
      return statement;

    const parameters = sql.match(/\?/g)?.length ?? 0;

    if (limit) assert.ok(parameters <= VARIABLE_LIMIT);

    if (sql.startsWith("INSERT INTO fact_data")) {
      const run = statement.run.bind(statement);

      statement.run = (...args: unknown[]) => {
        sizes.push(parameters);

        return run(...args);
      };
    }

    return statement;
  }) as typeof db.prepare;

  return sizes;
}

it("записывает факты, перегрузки и 1000 кандидатов пакетами при полной и выборочной записи", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const { maps, facts } = batchFixture(LARGE_FIXTURE_ROWS);
  const sizes = observeBatches(db);

  for (const repo of ["retained", "app"]) {
    writeRepo(
      db,
      repo,
      maps,
      META,
    );
  }

  assert.deepEqual(sqlFactsOfFile({ db, repo: "app" }, FILE), facts);

  const revision = readPublication(db);
  const replacement = batchFixture(LARGE_FIXTURE_ROWS);
  replacement.facts.pop();

  writeRepo(
    db,
    "app",
    replacement.maps,
    META,
    PLAN,
  );

  assert.notEqual(readPublication(db), revision);

  assert.deepEqual(
    sqlFactsOfFile({ db, repo: "app" }, FILE),
    replacement.facts,
  );

  assert.deepEqual(sqlFactsOfFile({ db, repo: "retained" }, FILE), facts);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.ok(sizes.length < facts.length);

  const expected = EXPECTED_BATCH_ROWS * FACT_WIDTH;
  assert.ok(sizes.includes(expected));
  assert.ok(sizes.every((size) => size <= expected));
});

for (const limit of ["configured", "fallback"] as const) {
  const source =
    limit === "configured" ? "сборки SQLite" : "при отсутствии compile option";

  it(`соблюдает лимит ${VARIABLE_LIMIT} параметров ${source}`, (t) => {
    const db = openIndex(":memory:");
    t.after(() => db.close());
    const sizes = observeBatches(db, limit);
    const { maps, facts } = batchFixture(LARGE_FIXTURE_ROWS);

    for (const plan of [null, PLAN]) {
      writeRepo(
        db,
        "app",
        maps,
        META,
        plan,
      );

      assert.deepEqual(sqlFactsOfFile({ db, repo: "app" }, FILE), facts);
    }

    const fullBatch = Math.floor(VARIABLE_LIMIT / FACT_WIDTH) * FACT_WIDTH;
    assert.ok(sizes.includes(fullBatch));
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  });
}
