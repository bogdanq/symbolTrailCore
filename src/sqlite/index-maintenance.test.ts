/** Обслуживание индексов сохраняет данные, ограничения и публикацию схемы 26. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import Database from "better-sqlite3";
import {
  openIndex,
  openIndexRead,
  readFactsMap,
  readPublication,
  readSchemaVersion,
  SCHEMA_VERSION,
  sqlShaPoints,
  writeRepo,
  type IndexDb,
  type RepoMaps,
} from "./store.ts";
import { decl } from "../mcp-graph/facts-query/card/fixture.ts";
import { candidateMaps, CANDIDATE_META } from "./target-candidates.support.ts";
import { queryPlan } from "./test/address-plans.ts";
import { storageFixture } from "./test/storage.ts";

const LEGACY_INDEXES_SQL = `
  CREATE INDEX fact_decl_repo ON fact_data(repo, id) WHERE role = 'decl';
  CREATE INDEX sha_point_file_symbol ON sha_point(repo, file, symbol);
  CREATE UNIQUE INDEX candidate_target_library ON candidate_target(lib_id)
    WHERE kind = 'library';
`;

const DROP_INDEXES_SQL = `
  DROP INDEX fact_decl_repo;
  DROP INDEX sha_point_file_symbol;
  DROP INDEX candidate_target_library;
`;

function maintenanceFixture(): RepoMaps {
  const maps = storageFixture();
  const candidates = candidateMaps();
  const file = "папка/модуль.ts";

  const second = decl(
    file,
    "вторая",
    3,
  );

  maps.factsMap[file]!.facts.push(second);
  maps.fileMap = { ...maps.fileMap, ...candidates.fileMap };
  maps.factsMap = { ...maps.factsMap, ...candidates.factsMap };
  maps.libs = candidates.libs;

  maps.gitMap = {
    commits: {
      before: { author: "author", at: "before", message: "before" },
    },
    blame: {},
    decl_lines: {},
    sha_points: { before: [{ file, symbol: second.symbol }] },
  };

  return maps;
}

function indexColumns(db: IndexDb, name: string): string[] {
  return db
    .prepare<[string], { name: string }>(
      "SELECT name FROM pragma_index_info(?) ORDER BY seqno",
    )
    .all(name)
    .map((row) => row.name);
}

it("создаёт узкие индексы и использует библиотечный индекс для проверки FK", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const maps = maintenanceFixture();

  writeRepo(
    db,
    "app",
    maps,
    CANDIDATE_META,
  );

  assert.deepEqual(indexColumns(db, "fact_decl_repo"), ["repo"]);
  assert.deepEqual(indexColumns(db, "sha_point_file_symbol"), ["repo", "file"]);

  const declarations = queryPlan(
    db,
    "SELECT id FROM fact_data WHERE repo = ? AND role = 'decl' ORDER BY id",
    ["app"],
  );

  assert.ok(declarations.some((step) => step.includes("fact_decl_repo")));
  assert.ok(declarations.every((step) => !step.includes("TEMP B-TREE")));

  const cleanup = queryPlan(
    db,
    "DELETE FROM lib WHERE repo = ?",
    ["app"],
  );

  assert.ok(
    cleanup.some((step) =>
      step.includes(
        "SEARCH candidate_target USING COVERING INDEX candidate_target_library (lib_id=?)",
      ),
    ),
    cleanup.join("\n"),
  );

  assert.throws(
    () =>
      db
        .prepare(
          `
        INSERT INTO candidate_target(kind, lib_id)
        SELECT kind, lib_id FROM candidate_target WHERE kind = 'library' LIMIT 1
      `,
        )
        .run(),
    /UNIQUE constraint failed: candidate_target.lib_id/,
  );

  assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

for (const state of ["legacy", "missing"] as const) {
  it(`обновляет ${state} индексы один раз без изменения данных и публикации`, (t) => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "index-maintenance-"),
    );

    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const file = path.join(directory, "index.sqlite");
    const initial = openIndex(file);

    t.after(() => {
      if (initial.open) initial.close();
    });

    const maps = maintenanceFixture();

    writeRepo(
      initial,
      "app",
      maps,
      CANDIDATE_META,
    );

    const publication = readPublication(initial);
    const points = maps.gitMap.sha_points.before;

    initial.exec(DROP_INDEXES_SQL);

    if (state === "legacy") initial.exec(LEGACY_INDEXES_SQL);

    const oldSchema = initial.pragma("schema_version", { simple: true });
    initial.close();
    const reader = openIndexRead(file);
    t.after(() => reader.close());

    assert.deepEqual(readFactsMap(reader, "app"), maps.factsMap);

    assert.deepEqual(
      sqlShaPoints({ db: reader, repo: "app" }, "before"),
      points,
    );

    assert.deepEqual(
      indexColumns(reader, "fact_decl_repo"),
      state === "legacy" ? ["repo", "id"] : [],
    );

    let upgradedSchema: unknown;

    for (let reopen = 0; reopen < 2; reopen += 1) {
      const writer = openIndex(file);

      try {
        assert.deepEqual(indexColumns(writer, "fact_decl_repo"), ["repo"]);

        assert.deepEqual(indexColumns(writer, "sha_point_file_symbol"), [
          "repo",
          "file",
        ]);

        assert.ok(
          queryPlan(
            writer,
            "DELETE FROM lib WHERE repo = ?",
            ["app"],
          ).some((step) => step.includes("INDEX candidate_target_library")),
        );

        assert.equal(readSchemaVersion(writer), SCHEMA_VERSION);
        assert.equal(readPublication(writer), publication);
        assert.equal(readPublication(reader), publication);
        assert.deepEqual(readFactsMap(writer, "app"), maps.factsMap);

        assert.deepEqual(
          sqlShaPoints({ db: writer, repo: "app" }, "before"),
          points,
        );

        assert.deepEqual(writer.prepare("PRAGMA foreign_key_check").all(), []);

        assert.deepEqual(
          writer
            .prepare(
              `
            SELECT idx FROM sqlite_stat1
            WHERE idx IN (
              'candidate_target_library', 'fact_decl_repo', 'sha_point_file_symbol'
            ) ORDER BY idx
          `,
            )
            .all(),
          [
            { idx: "candidate_target_library" },
            { idx: "fact_decl_repo" },
            { idx: "sha_point_file_symbol" },
          ],
        );

        const schema = writer.pragma("schema_version", { simple: true });

        if (reopen === 0) {
          assert.notEqual(schema, oldSchema);
          upgradedSchema = schema;
        }

        else {
          assert.equal(schema, upgradedSchema);
        }
      }

      finally {
        writer.close();
      }
    }
  });
}

it("откатывает все изменения индексов при ошибке и позволяет повторить открытие", (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "index-maintenance-rollback-"),
  );

  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "index.sqlite");
  const initial = openIndex(file);

  t.after(() => {
    if (initial.open) initial.close();
  });

  const maps = maintenanceFixture();

  writeRepo(
    initial,
    "app",
    maps,
    CANDIDATE_META,
  );

  const publication = readPublication(initial);
  initial.exec(DROP_INDEXES_SQL);
  initial.exec(LEGACY_INDEXES_SQL);
  const schema = initial.pragma("schema_version", { simple: true });
  initial.close();
  const exec = Database.prototype.exec;
  const failure = new Error("Ошибка пересоздания индекса истории");

  Database.prototype.exec = function (sql: string) {
    if (sql.startsWith("CREATE INDEX sha_point_file_symbol")) throw failure;

    return exec.call(this, sql);
  };

  try {
    assert.throws(
      () => openIndex(file),
      (error) => error === failure,
    );
  }

  finally {
    Database.prototype.exec = exec;
  }

  const reader = openIndexRead(file);

  try {
    assert.deepEqual(indexColumns(reader, "fact_decl_repo"), ["repo", "id"]);

    assert.deepEqual(indexColumns(reader, "sha_point_file_symbol"), [
      "repo",
      "file",
      "symbol",
    ]);

    assert.equal(reader.pragma("schema_version", { simple: true }), schema);
    assert.equal(readPublication(reader), publication);
    assert.deepEqual(readFactsMap(reader, "app"), maps.factsMap);
  }

  finally {
    reader.close();
  }

  const writer = openIndex(file);

  try {
    assert.deepEqual(indexColumns(writer, "fact_decl_repo"), ["repo"]);
    assert.equal(readPublication(writer), publication);
    assert.deepEqual(readFactsMap(writer, "app"), maps.factsMap);
  }

  finally {
    writer.close();
  }
});
