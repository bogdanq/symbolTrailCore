/** Полная замена root и откат сохраняют адресные счётчики других репозиториев. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  readPublication,
  sqlFactsOfFile,
  writeRepo,
} from "./store.ts";
import {
  FILE,
  SHARED_ADDRESS,
  FACT_COUNT,
  META,
  sharedReferences,
  observeReferenceUpdates,
  assertReferences,
} from "./test/fact-references.ts";

it("полная замена root сохраняет счётчики общих адресов другого root", () => {
  const db = openIndex(":memory:");
  const retained = sharedReferences();
  const replacement = sharedReferences(25, "replacement-address");
  const sharedAgain = sharedReferences(10);

  try {
    for (const repo of ["retained", "app"]) {
      writeRepo(
        db,
        repo,
        retained,
        META,
      );
    }

    const publication = readPublication(db);

    observeReferenceUpdates(db);

    writeRepo(
      db,
      "app",
      replacement,
      META,
    );

    assertReferences(
      db,
      SHARED_ADDRESS,
      FACT_COUNT,
    );

    assertReferences(
      db,
      "replacement-address",
      25,
    );

    assert.deepEqual(
      db
        .prepare(
          `SELECT COUNT(*) AS count FROM reference_updates
         WHERE id = (SELECT id FROM fact_string WHERE value = 'replacement-address')`,
        )
        .get(),
      { count: 1 },
    );

    assert.deepEqual(
      sqlFactsOfFile({ db, repo: "retained" }, FILE),
      retained.factsMap[FILE]!.facts,
    );

    assert.deepEqual(
      sqlFactsOfFile({ db, repo: "app" }, FILE),
      replacement.factsMap[FILE]!.facts,
    );

    assert.notEqual(readPublication(db), publication);
    db.exec("DELETE FROM reference_updates");

    writeRepo(
      db,
      "app",
      sharedAgain,
      META,
    );

    assertReferences(
      db,
      SHARED_ADDRESS,
      FACT_COUNT + 10,
    );

    assert.equal(
      db
        .prepare(
          "SELECT id FROM fact_string WHERE value = 'replacement-address'",
        )
        .get(),
      undefined,
    );

    assert.deepEqual(
      db
        .prepare(
          `SELECT COUNT(*) AS count FROM reference_updates
         WHERE id = (SELECT id FROM fact_string WHERE value = ?)`,
        )
        .get(SHARED_ADDRESS),
      { count: 1 },
    );

    assert.deepEqual(
      sqlFactsOfFile({ db, repo: "retained" }, FILE),
      retained.factsMap[FILE]!.facts,
    );

    assert.deepEqual(
      sqlFactsOfFile({ db, repo: "app" }, FILE),
      sharedAgain.factsMap[FILE]!.facts,
    );
  }

  finally {
    db.close();
  }
});

for (const failure of [
  {
    name: "до подсчёта ссылок",
    sql: "BEFORE INSERT ON main.fact_data WHEN NEW.line = 2",
  },
  {
    name: "после подсчёта ссылок",
    sql: "BEFORE UPDATE ON main.index_publication",
  },
]) {
  for (const existingRoot of [false, true]) {
    const stage = existingRoot ? "при замене root" : "в пустой базе";

    it(`откатывает данные и восстанавливает INSERT-триггер ${stage} при ошибке ${failure.name}`, () => {
      const db = openIndex(":memory:");
      const maps = sharedReferences();

      try {
        if (existingRoot) {
          writeRepo(
            db,
            "retained",
            maps,
            META,
          );

          writeRepo(
            db,
            "app",
            sharedReferences(FACT_COUNT, "previous-address"),
            META,
          );
        }

        const before = {
          publication: readPublication(db),
          repos: db.prepare("SELECT name FROM repo ORDER BY name").all(),
          facts: db.prepare("SELECT * FROM fact_data ORDER BY id").all(),
          strings: db.prepare("SELECT * FROM fact_string ORDER BY id").all(),
          files: db.prepare("SELECT * FROM fact_file ORDER BY id").all(),
        };

        observeReferenceUpdates(db);

        db.exec(`
        CREATE TEMP TRIGGER reject_write
        ${failure.sql} BEGIN
          SELECT RAISE(ABORT, 'write interrupted');
        END;
      `);

        assert.throws(
          () =>
            writeRepo(
              db,
              "app",
              maps,
              META,
            ),
          /write interrupted/,
        );

        assert.equal(readPublication(db), before.publication);

        assert.deepEqual(
          db.prepare("SELECT name FROM repo ORDER BY name").all(),
          before.repos,
        );

        assert.deepEqual(
          db.prepare("SELECT * FROM fact_data ORDER BY id").all(),
          before.facts,
        );

        assert.deepEqual(
          db.prepare("SELECT * FROM fact_string ORDER BY id").all(),
          before.strings,
        );

        assert.deepEqual(
          db.prepare("SELECT * FROM fact_file ORDER BY id").all(),
          before.files,
        );

        if (!existingRoot) {
          assert.equal(readPublication(db), undefined);
          assert.deepEqual(before.repos, []);
          assert.deepEqual(before.facts, []);
          assert.deepEqual(before.strings, []);
          assert.deepEqual(before.files, []);
        }

        assert.deepEqual(
          db.prepare("SELECT id FROM reference_updates").all(),
          [],
        );

        assert.deepEqual(
          db
            .prepare(
              "SELECT name FROM sqlite_schema WHERE type = 'trigger' AND name = 'fact_strings_ai'",
            )
            .all(),
          [{ name: "fact_strings_ai" }],
        );

        db.exec("DROP TRIGGER reject_write");

        writeRepo(
          db,
          "app",
          maps,
          META,
        );

        assertReferences(
          db,
          SHARED_ADDRESS,
          FACT_COUNT * (existingRoot ? 2 : 1),
        );

        const updates = existingRoot
          ? db
              .prepare(
                `SELECT COUNT(*) AS count FROM reference_updates
             WHERE id = (SELECT id FROM fact_string WHERE value = ?)`,
              )
              .get(SHARED_ADDRESS)
          : db.prepare("SELECT COUNT(*) AS count FROM reference_updates").get();

        assert.deepEqual(updates, { count: 1 });

        assert.deepEqual(
          sqlFactsOfFile({ db, repo: "app" }, FILE),
          maps.factsMap[FILE]!.facts,
        );

        if (existingRoot) {
          assert.deepEqual(
            sqlFactsOfFile({ db, repo: "retained" }, FILE),
            maps.factsMap[FILE]!.facts,
          );
        }

        assert.ok(readPublication(db));
      }

      finally {
        db.close();
      }
    });
  }
}
