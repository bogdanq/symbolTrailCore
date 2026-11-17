/** Полный SQL-поиск сохраняет порядок и читает факты пакетами вместо N+1. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  readFactFiles,
  sqlFactsOfFile,
  writeRepo,
  type IndexDb,
} from "../../sqlite/store.ts";
import {
  candidateMaps,
  CANDIDATE_FILE,
} from "../../sqlite/target-candidates.support.ts";
import { sqlRefactorMaps } from "../../sqlite/test/sql-refactor.ts";
import { graphFromMaps } from "../load.ts";
import { allFacts } from "./facts.ts";

function observeReads(db: IndexDb): string[] {
  const prepare = db.prepare.bind(db);
  const reads: string[] = [];

  db.prepare = ((sql: string) => {
    const statement = prepare(sql);
    const all = statement.all.bind(statement);
    const get = statement.get.bind(statement);
    const iterate = statement.iterate.bind(statement);

    statement.all = (...parameters: unknown[]) => {
      reads.push(sql);

      return all(...parameters);
    };

    statement.get = (...parameters: unknown[]) => {
      reads.push(sql);

      return get(...parameters);
    };

    statement.iterate = (...parameters: unknown[]) => {
      reads.push(sql);

      return iterate(...parameters);
    };

    return statement;
  }) as typeof db.prepare;

  return reads;
}

it("сохраняет кандидатов, библиотеки и порядок на границах пакетов", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const candidates = candidateMaps();

  const files = [
    "z.ts",
    CANDIDATE_FILE,
    ...Array.from({ length: 60 }, (_, i) => `f${i}.ts`),
    "empty.ts",
    "папка/😀.ts",
  ];

  const maps = sqlRefactorMaps(files);
  maps.libs = candidates.libs;

  for (const file of files) {
    maps.factsMap[file] = {
      facts:
        file === "empty.ts"
          ? []
          : Array.from(
              { length: file === CANDIDATE_FILE ? 1100 : 1 },
              (_, i) => ({
                ...candidates.factsMap[CANDIDATE_FILE].facts[i % 3],
                symbol: `${file}/${i}/run`,
              }),
            ),
    };
  }

  writeRepo(
    db,
    "app",
    maps,
    { root: "/sql-refactor", at: "one" },
  );

  writeRepo(
    db,
    "other",
    candidates,
    { root: "/other", at: "one" },
  );

  const scope = { db, repo: "app" };

  const graph = graphFromMaps(
    maps.fileMap,
    {},
    { root: "/sql-refactor", at: "one" },
  );

  graph.sql = scope;
  graph.repo = "app";
  const reads = observeReads(db);
  const actual = allFacts(graph);
  const observed = [...reads];

  const expected = readFactFiles(db, "app").flatMap((file) =>
    sqlFactsOfFile(scope, file).map((fact) => ({ file, fact, repo: "app" })),
  );

  assert.deepEqual(actual, expected);
  assert.ok(observed.length <= 4, `SQL-чтений: ${observed.length}`);
  assert.equal(observed.filter((sql) => sql.includes("FROM fact f")).length, 1);
  assert.equal(observed.filter((sql) => sql.includes("FROM lib")).length, 1);
  assert.ok(expected.length > 1024);
  assert.ok(expected.every((row) => row.file !== "empty.ts"));

  graph.repo = undefined;

  assert.deepEqual(
    allFacts(graph),
    expected.map(({ repo: _repo, ...row }) => row),
  );

  graph.sql = { db, repo: "missing" };
  assert.deepEqual(allFacts(graph), []);
});
