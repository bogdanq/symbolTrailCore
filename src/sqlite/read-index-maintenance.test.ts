/** Обслуживание индексов сохраняет данные, readonly-чтение и версию схемы. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import Database from "better-sqlite3";
import {
  openIndex,
  openIndexRead,
  readPublication,
  readRepo,
  readSimilarChunks,
  readSchemaVersion,
  sqlShasForIssue,
  writeRepo,
  type IndexDb,
} from "./store.ts";
import { sqlRefactorMaps } from "./test/sql-refactor.ts";

const LEGACY_INDEXES = `
  CREATE INDEX chunk_repo_file_symbol ON chunk(repo, file, symbol);
  CREATE INDEX commit_issue_issue ON commit_issue(repo, issue_id);
`;

function names(db: IndexDb): Set<string> {
  return new Set(
    db
      .prepare<[], { name: string }>(
        "SELECT name FROM sqlite_schema WHERE type = 'index'",
      )
      .all()
      .map((row) => row.name),
  );
}

function assertCurrentIndexes(db: IndexDb): void {
  const indexes = names(db);

  for (const name of [
    "file_abs_path",
    "commit_issue_issue_sha",
    "chunk_repo_file",
    "chunk_symbol_uq",
    "chunk_file_uq",
    "fact_initialized_by",
  ])
    assert.ok(indexes.has(name), name);

  assert.equal(indexes.has("chunk_repo_file_symbol"), false);
  assert.equal(indexes.has("commit_issue_issue"), false);
  assert.equal(readSchemaVersion(db), 27);
}

it("создаёт новую базу без избыточных индексов", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  assertCurrentIndexes(db);
});

for (const missingNewIndexes of [true, false]) {
  it(`обновляет старые индексы при missing=${missingNewIndexes}`, (t) => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "sql-index-maintenance-"),
    );

    const file = path.join(root, "index.sqlite");
    let db = openIndex(file);

    t.after(() => {
      if (db.open) db.close();

      fs.rmSync(root, { recursive: true, force: true });
    });

    const maps = sqlRefactorMaps(["a.ts"]);

    maps.chunkMap.chunks = [undefined, "a.ts/run"].map((symbol, index) => ({
      file: "a.ts",
      symbol,
      line: index + 1,
      span_start: 0,
      span_end: 4,
      text: "body",
      embedding: Array.from({ length: 768 }, (_, i) => Number(i === index)),
    }));

    const similar = (connection: IndexDb) =>
      [undefined, "a.ts/run"].map((selfSymbol) =>
        readSimilarChunks(connection, {
          repo: "app",
          selfFile: "a.ts",
          selfSymbol,
          exclude: [],
          includeTest: true,
        }),
      );

    maps.gitMap.commits.sha = { author: "a", at: "now", message: "TASK-1" };

    maps.issueMap.issues["TASK-1"] = {
      id: "TASK-1",
      title: "task",
      status: "open",
      url: "",
    };

    maps.issueMap.commit_issue.sha = ["TASK-1"];

    writeRepo(
      db,
      "app",
      maps,
      { root: "/sql-refactor", at: "one" },
    );

    const publication = readPublication(db);
    const expected = readRepo(db, "app");
    const expectedSimilar = similar(db);
    db.exec(LEGACY_INDEXES);

    if (missingNewIndexes) {
      db.exec("DROP INDEX file_abs_path; DROP INDEX commit_issue_issue_sha;");
    }

    db.close();
    const reader = openIndexRead(file);

    try {
      assert.ok(names(reader).has("chunk_repo_file_symbol"));
      assert.equal(readPublication(reader), publication);
      assert.deepEqual(readRepo(reader, "app"), expected);
      assert.deepEqual(similar(reader), expectedSimilar);

      assert.deepEqual(sqlShasForIssue({ db: reader, repo: "app" }, "TASK-1"), [
        "sha",
      ]);
    }

    finally {
      reader.close();
    }

    for (let reopen = 0; reopen < 2; reopen++) {
      db = openIndex(file);
      assertCurrentIndexes(db);
      assert.equal(readPublication(db), publication);
      assert.deepEqual(readRepo(db, "app"), expected);
      assert.deepEqual(similar(db), expectedSimilar);
      assert.deepEqual(sqlShasForIssue({ db, repo: "app" }, "TASK-1"), ["sha"]);

      const plan = db
        .prepare(
          `
        EXPLAIN QUERY PLAN SELECT DISTINCT sha FROM commit_issue
        WHERE repo = ? AND issue_id = ? ORDER BY sha
      `,
        )
        .all("app", "TASK-1") as { detail: string }[];

      assert.ok(
        plan.some((row) =>
          row.detail.includes(
            "COVERING INDEX commit_issue_issue_sha (repo=? AND issue_id=?)",
          ),
        ),
      );

      db.close();
    }
  });
}

it("откатывает уже созданные индексы при ошибке обслуживания", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sql-index-rollback-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "index.sqlite");
  const db = openIndex(file);
  t.after(() => db.close());
  db.exec(LEGACY_INDEXES);
  db.exec("DROP INDEX file_abs_path; DROP INDEX commit_issue_issue_sha;");
  const exec = Database.prototype.exec;

  t.mock.method(
    Database.prototype,
    "exec",
    function (this: IndexDb, sql: string) {
      if (sql.startsWith("CREATE INDEX commit_issue_issue_sha")) {
        throw new Error("index creation failed");
      }

      return exec.call(this, sql);
    },
  );

  assert.throws(() => openIndex(file), /index creation failed/);
  const indexes = names(db);
  assert.equal(indexes.has("file_abs_path"), false);
  assert.equal(indexes.has("commit_issue_issue_sha"), false);
  assert.ok(indexes.has("commit_issue_issue"));
  assert.ok(indexes.has("chunk_repo_file_symbol"));
  assert.equal(db.inTransaction, false);
});
