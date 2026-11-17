/** Инвалидирование сохраняет границы файлов и каталогов и использует индекс. */
import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import {
  invalidateSourceStamps,
  openIndex,
  readStoredRepoState,
  writeRepo,
} from "./store.ts";
import { sqlRefactorMaps } from "./test/sql-refactor.ts";

it("объединяет вложенные пути и не задевает соседние каталоги", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());

  const files = [
    "src/a.ts",
    "src/под/😀.ts",
    "src-extra/b.ts",
    "src0/c.ts",
    "src-file.ts",
  ];

  const maps = sqlRefactorMaps(files);

  writeRepo(
    db,
    "app",
    maps,
    { root: "/sql-refactor", at: "one" },
  );

  const queries: { sql: string; parameters: unknown[] }[] = [];
  const prepare = db.prepare.bind(db);

  db.prepare = ((sql: string) => {
    const statement = prepare(sql);

    if (/^\s*UPDATE file SET/.test(sql)) {
      const run = statement.run.bind(statement);

      statement.run = (...parameters: unknown[]) => {
        queries.push({ sql, parameters });

        return run(...parameters);
      };
    }

    return statement;
  }) as typeof db.prepare;

  invalidateSourceStamps(db, [
    path.resolve("/sql-refactor/src/под"),
    path.resolve("/sql-refactor/src-file.ts"),
    path.resolve("/sql-refactor/src"),
    path.resolve("/sql-refactor/src/a.ts"),
    path.resolve("/sql-refactor/src/"),
  ]);

  const state = readStoredRepoState(db, "app")!;

  for (const file of files) {
    const changed = file.startsWith("src/") || file === "src-file.ts";
    const row = state.files[file];
    assert.equal(row.contentHash, changed ? null : `hash:${file}`);
    assert.equal(row.size, changed ? null : 10);
    assert.equal(row.mtimeNs, changed ? null : "1234567890123456789");
  }

  assert.equal(queries.length, 2);

  for (const query of queries) {
    const plan = prepare(`EXPLAIN QUERY PLAN ${query.sql}`).all(
      ...query.parameters,
    ) as { detail: string }[];

    assert.ok(plan.some((row) => row.detail.includes("file_abs_path")));
    assert.ok(plan.every((row) => row.detail !== "SCAN file"));
  }
});

it("отличает точный файл от похожего имени и принимает корень", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const maps = sqlRefactorMaps(["a.ts", "a.ts.backup", "папка/b.ts"]);

  writeRepo(
    db,
    "app",
    maps,
    { root: "/sql-refactor", at: "one" },
  );

  invalidateSourceStamps(db, []);
  invalidateSourceStamps(db, [maps.fileMap["a.ts"].absPath]);
  assert.equal(readStoredRepoState(db, "app")!.files["a.ts"].contentHash, null);

  assert.equal(
    readStoredRepoState(db, "app")!.files["a.ts.backup"].contentHash,
    "hash:a.ts.backup",
  );

  invalidateSourceStamps(db, [path.parse(maps.fileMap["a.ts"].absPath).root]);

  assert.ok(
    Object.values(readStoredRepoState(db, "app")!.files).every(
      (file) => file.contentHash === null,
    ),
  );
});
