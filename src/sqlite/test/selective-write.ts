/** Наблюдение за физическими изменениями при публичной выборочной записи. */
import type { TestContext } from "node:test";
import { openIndex, writeRepo } from "../store.ts";
import {
  CANDIDATE_FILE,
  CANDIDATE_META,
  candidateMaps,
} from "../target-candidates.support.ts";

export function selectiveFixture(t: TestContext) {
  const db = openIndex(":memory:");
  const maps = candidateMaps();
  const node = maps.fileMap[CANDIDATE_FILE];

  if (!node) throw new Error("Не найден файл фикстуры");

  node.out = [
    {
      to: "types.ts",
      kind: "reexport",
      specifiers: ["Left", "Right"],
      nameLine: { Left: 0, Right: 2 },
      line: 0,
      importRange: { line: 1, column: 1, endLine: 1, endColumn: 21 },
    },
    { to: "setup.ts", kind: "import", specifiers: [], sideEffect: true },
  ];

  node.exports = {
    run: { file: CANDIDATE_FILE, line: 1, offset: 0 },
  };

  t.after(() => db.close());

  writeRepo(
    db,
    "app",
    maps,
    CANDIDATE_META,
  );

  const tables = [
    "fact_data",
    "fact_target_candidates",
    "candidate_target",
    "file_edge",
    "edge_specifier",
    "export",
  ];

  db.exec("CREATE TEMP TABLE writes (table_name TEXT, operation TEXT)");

  for (const table of tables) {
    for (const operation of ["INSERT", "UPDATE", "DELETE"]) {
      db.exec(`
        CREATE TEMP TRIGGER observe_${table}_${operation}
        AFTER ${operation} ON main.${table} BEGIN
          INSERT INTO writes VALUES ('${table}', '${operation}');
        END;
      `);
    }
  }

  const save = () =>
    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
      {
        files: [],
        resolve: [CANDIDATE_FILE],
        edges: [CANDIDATE_FILE],
        exports: [CANDIDATE_FILE],
        blame: [],
      },
    );

  return { db, maps, node, save };
}
