/** Публичная запись сокращает SQL-вызовы, сохраняя связи и атомарность пакетов. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  openIndex,
  readPublication,
  sqlFactsOfFile,
  writeRepo,
  type IndexDb,
} from "./store.ts";
import { storageFixture } from "./test/storage.ts";
import { FACT_INSERT_COLUMNS } from "./write/statements/facts.ts";

const FILE = "папка/модуль.ts";
const META = { root: "/app", at: "one", configuration: {} };
const PLAN = { files: [FILE], edges: [], exports: [], blame: [] };

function batchMaps(count = 37) {
  const maps = storageFixture();
  const [target, use] = maps.factsMap[FILE]!.facts;

  const declarations = Array.from({ length: count }, (_, index) => ({
    ...target,
    name: index === 0 ? target.name : `function${index}`,
    symbol: index === 0 ? target.symbol : `${target.symbol}${index}`,
    line: index + 1,
    signature: `function function${index}(): void`,
  }));

  const calls = Array.from({ length: count }, (_, index) => ({
    ...use,
    symbol: `${use.symbol}${index}`,
    line: index + count + 3,
    inClass: target.symbol,
    overrides: target.symbol,
  }));

  calls[0]!.targetCandidates = {
    reason: "union",
    complete: true,
    targets: Array.from({ length: 1000 }, () => ({
      kind: "indexed" as const,
      file: FILE,
      symbol: target.symbol,
      target: "declaration" as const,
    })),
  };

  maps.factsMap[FILE]!.facts = [
    ...declarations,
    {
      ...declarations[0]!,
      signature: "function function0(value: string): void",
    },
    ...calls,
  ];

  return maps;
}

function observeInserts(db: IndexDb): string[] {
  const prepare = db.prepare.bind(db);
  const inserts: string[] = [];

  db.prepare = ((sql: string) => {
    const statement = prepare(sql);

    if (/^INSERT INTO (fact_data|decl|fact_target_candidates)\b/.test(sql)) {
      const run = statement.run.bind(statement);

      statement.run = (...args: unknown[]) => {
        inserts.push(sql);

        return run(...args);
      };
    }

    return statement;
  }) as typeof db.prepare;

  return inserts;
}

it("записывает факты, перегрузки и 1000 кандидатов пакетами при полной и выборочной записи", () => {
  const db = openIndex(":memory:");
  const maps = batchMaps(137);
  const inserts = observeInserts(db);

  try {
    for (const repo of ["retained", "app"]) {
      writeRepo(
        db,
        repo,
        maps,
        META,
      );
    }

    assert.deepEqual(
      sqlFactsOfFile({ db, repo: "app" }, FILE),
      maps.factsMap[FILE]!.facts,
    );

    const revision = readPublication(db);
    const replacement = batchMaps(137);
    replacement.factsMap[FILE]!.facts.pop();

    writeRepo(
      db,
      "app",
      replacement,
      META,
      PLAN,
    );

    assert.notEqual(readPublication(db), revision);

    assert.deepEqual(
      sqlFactsOfFile({ db, repo: "app" }, FILE),
      replacement.factsMap[FILE]!.facts,
    );

    assert.deepEqual(
      sqlFactsOfFile({ db, repo: "retained" }, FILE),
      maps.factsMap[FILE]!.facts,
    );

    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);

    const factInserts = inserts.filter((sql) =>
      sql.startsWith("INSERT INTO fact_data"),
    );

    assert.ok(factInserts.length < maps.factsMap[FILE]!.facts.length);

    assert.ok(
      factInserts.some(
        (sql) =>
          (sql.match(/\?/g)?.length ?? 0) === 128 * FACT_INSERT_COLUMNS.length,
      ),
    );

    assert.ok(
      factInserts.every(
        (sql) =>
          (sql.match(/\?/g)?.length ?? 0) <= 128 * FACT_INSERT_COLUMNS.length,
      ),
    );
  }

  finally {
    db.close();
  }
});

for (const configured of [true, false]) {
  it(`соблюдает лимит 999 параметров ${configured ? "сборки SQLite" : "при отсутствии compile option"}`, () => {
    const db = openIndex(":memory:");
    const prepare = db.prepare.bind(db);

    db.prepare = ((sql: string) => {
      if (sql.includes("FROM pragma_compile_options")) {
        return prepare(
          `SELECT 'MAX_VARIABLE_NUMBER=999' AS compile_options${configured ? "" : " WHERE 0"}`,
        );
      }

      if (/^INSERT INTO (fact_data|decl|fact_target_candidates)\b/.test(sql)) {
        assert.ok((sql.match(/\?/g)?.length ?? 0) <= 999);
      }

      return prepare(sql);
    }) as typeof db.prepare;

    const inserts = observeInserts(db);
    const maps = batchMaps(137);

    try {
      for (const plan of [null, PLAN]) {
        writeRepo(
          db,
          "app",
          maps,
          META,
          plan,
        );

        assert.deepEqual(
          sqlFactsOfFile({ db, repo: "app" }, FILE),
          maps.factsMap[FILE]!.facts,
        );
      }

      assert.ok(
        inserts.some(
          (sql) =>
            sql.startsWith("INSERT INTO fact_data") &&
            (sql.match(/\?/g)?.length ?? 0) === 29 * FACT_INSERT_COLUMNS.length,
        ),
      );

      assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    }

    finally {
      db.close();
    }
  });
}

for (const selective of [false, true]) {
  it(`откатывает уже записанные пакеты и позволяет повторить ${selective ? "выборочную" : "полную"} запись`, () => {
    const db = openIndex(":memory:");
    const maps = batchMaps();

    try {
      if (selective)
        writeRepo(
          db,
          "app",
          maps,
          META,
        );

      const revision = readPublication(db);
      const invalid = batchMaps();

      invalid.factsMap[FILE]!.facts.push({
        role: "call",
        name: "invalid",
        symbol: "invalid",
        line: 1000,
        originResolution: { source: "typescript", target: "declaration" },
      });

      assert.throws(
        () =>
          writeRepo(
            db,
            "app",
            invalid,
            META,
            selective ? PLAN : null,
          ),
        /CHECK constraint failed/,
      );

      assert.equal(db.inTransaction, false);
      assert.equal(readPublication(db), revision);

      assert.deepEqual(
        sqlFactsOfFile({ db, repo: "app" }, FILE),
        selective ? maps.factsMap[FILE]!.facts : [],
      );

      writeRepo(
        db,
        "app",
        maps,
        META,
        selective ? PLAN : null,
      );

      assert.deepEqual(
        sqlFactsOfFile({ db, repo: "app" }, FILE),
        maps.factsMap[FILE]!.facts,
      );

      assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    }

    finally {
      db.close();
    }
  });
}

it("сохраняет связи при случайном распределении ROWID на границе 64-битного числа", () => {
  const db = openIndex(":memory:");
  const seed = storageFixture();

  seed.factsMap[FILE]!.facts = [
    { role: "call", name: "seed", symbol: "seed", line: 1 },
  ];

  try {
    writeRepo(
      db,
      "retained",
      seed,
      META,
    );

    db.prepare("UPDATE fact_data SET id = ?").run(
      BigInt("9223372036854775805"),
    );

    const maps = batchMaps();

    writeRepo(
      db,
      "app",
      maps,
      META,
    );

    const linked = db
      .prepare<{ symbol: string }, { count: number }>(
        `SELECT COUNT(*) AS count FROM fact_target_candidates c
       JOIN fact_data f ON f.id = c.fact_id
       JOIN fact_string s ON s.id = f.symbol_id
       WHERE f.repo = 'app' AND s.value = @symbol`,
      )
      .get({ symbol: maps.factsMap[FILE]!.facts[38]!.symbol });

    assert.equal(linked!.count, 1000);

    assert.deepEqual(
      db
        .prepare(
          "SELECT COUNT(*) AS count FROM decl d JOIN fact_data f ON f.id = d.fact_id WHERE f.repo = 'app'",
        )
        .get(),
      { count: 38 },
    );

    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }

  finally {
    db.close();
  }
});

it("добавляет индекс удаления объявлений в существующую схему без новой публикации", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "decl-line-index-"));
  const file = path.join(root, "index.sqlite");
  let db = openIndex(file);

  try {
    writeRepo(
      db,
      "app",
      batchMaps(),
      META,
    );

    const revision = readPublication(db);
    db.exec("DROP INDEX decl_line_file");
    db.close();
    db = openIndex(file);

    assert.equal(readPublication(db), revision);

    const plan = db
      .prepare<[string, string], { detail: string }>(
        "EXPLAIN QUERY PLAN DELETE FROM decl_line WHERE repo = ? AND file = ?",
      )
      .all("app", FILE);

    assert.ok(
      plan.some(
        (row) =>
          row.detail.includes("decl_line_file") &&
          row.detail.includes("file=?"),
      ),
    );
  }

  finally {
    if (db.open) db.close();

    fs.rmSync(root, { recursive: true, force: true });
  }
});
