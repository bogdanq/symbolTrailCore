/** Повреждённые аргументы в SQLite отклоняются через публичные операции чтения. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { FactValidationError } from "./errors";
import { openIndex, readFactsMap, sqlFactsOfFile, writeRepo } from "./store";
import { FILE, META, mapsFor } from "./property-key-fixture";

const FACT = {
  role: "call",
  name: "consume",
  symbol: `${FILE}//consume/call`,
  line: 1,
} as const;

for (const args of [undefined, [], ["value", ""]]) {
  it(`сохраняет допустимые аргументы ${JSON.stringify(args)}`, (t) => {
    const db = openIndex(":memory:");
    t.after(() => db.close());
    const fact = { ...FACT, ...(args ? { args } : {}) };

    writeRepo(
      db,
      "app",
      mapsFor([fact]),
      META,
    );

    assert.deepEqual(readFactsMap(db, "app")[FILE]?.facts, [fact]);
    assert.deepEqual(sqlFactsOfFile({ db, repo: "app" }, FILE), [fact]);
  });
}

for (const args of [
  "{",
  "null",
  "{}",
  '"value"',
  "[42]",
  "[null]",
  '["ok",false]',
]) {
  it(`отклоняет повреждённые аргументы ${args}`, (t) => {
    const db = openIndex(":memory:");
    t.after(() => db.close());

    writeRepo(
      db,
      "app",
      mapsFor([FACT]),
      META,
    );

    db.prepare("UPDATE fact_data SET args_json = ?").run(args);

    for (const read of [
      () => readFactsMap(db, "app"),
      () => sqlFactsOfFile({ db, repo: "app" }, FILE),
    ]) {
      assert.throws(read, (error: unknown) => {
        assert.ok(error instanceof FactValidationError);
        assert.match(error.message, /app\/entry\.ts/);
        assert.ok(error.message.includes(FACT.symbol));

        if (args === "{") assert.ok(error.cause instanceof SyntaxError);

        return true;
      });
    }
  });
}
