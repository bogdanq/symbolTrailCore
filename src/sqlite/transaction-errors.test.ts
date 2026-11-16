/** Автоматический откат SQLite не должен скрывать исходную ошибку записи. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  withImmediate,
  withReadTransaction,
  type IndexDb,
} from "./store.ts";

const INSERT_REPO =
  "INSERT INTO repo(name, root, at) VALUES ('app', '/app', 'now')";

const INSERT_CONFLICT =
  "INSERT OR ROLLBACK INTO repo(name, root, at) VALUES ('app', '/app', 'now')";

function conflict(db: IndexDb): void {
  db.exec(INSERT_REPO);
  db.exec(INSERT_CONFLICT);
}

it("сохраняет ошибку ограничения при автоматическом откате write-транзакции", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());

  assert.throws(
    () => withImmediate(db, () => conflict(db)),
    /UNIQUE constraint failed: repo.name/,
  );

  assert.equal(db.inTransaction, false);
  assert.equal(db.prepare("SELECT 1 FROM repo").get(), undefined);
  withImmediate(db, () => db.exec(INSERT_REPO));
  assert.ok(db.prepare("SELECT 1 FROM repo").get());
});

it("сохраняет исходную ошибку после await и автоматического отката", async (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());

  await assert.rejects(
    withReadTransaction(db, async () => {
      await Promise.resolve();
      conflict(db);
    }),
    /UNIQUE constraint failed: repo.name/,
  );

  assert.equal(db.inTransaction, false);
  assert.equal(db.prepare("SELECT 1 FROM repo").get(), undefined);
});

it("освобождает снимок после успеха и ошибки чтения", async (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const failure = new Error("read failed");

  const result = await withReadTransaction(db, async () => {
    await Promise.resolve();
    assert.equal(db.inTransaction, true);

    return "snapshot";
  });

  assert.equal(result, "snapshot");
  assert.equal(db.inTransaction, false);

  await assert.rejects(
    withReadTransaction(db, () => {
      throw failure;
    }),
    (error) => error === failure,
  );

  assert.equal(db.inTransaction, false);
});

it("сохраняет обе причины, если операция и сам откат завершились ошибками", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const cause = new Error("operation failed");
  const rollbackError = new Error("rollback failed");
  const exec = db.exec.bind(db);

  t.mock.method(
    db,
    "exec",
    (sql: string): IndexDb => {
      if (sql === "ROLLBACK") throw rollbackError;

      return exec(sql);
    },
  );

  try {
    assert.throws(
      () =>
        withImmediate(db, () => {
          throw cause;
        }),
      (error: unknown) =>
        error instanceof Error &&
        "cause" in error &&
        error.cause === cause &&
        "rollbackError" in error &&
        error.rollbackError === rollbackError,
    );
  }

  finally {
    exec("ROLLBACK");
  }
});
