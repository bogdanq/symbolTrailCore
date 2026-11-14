import assert from "node:assert/strict";
import { it } from "node:test";
import { openIndex, readFactsMap, writeRepo } from "./store";
import { FILE, META, mapsFor } from "./property-key-fixture";

for (const dictionary of ["fact_string", "fact_file"] as const) {
  it(`сохраняет точные ID ${dictionary} выше Number.MAX_SAFE_INTEGER`, (t) => {
    const db = openIndex(":memory:");
    t.after(() => db.close());
    const boundary = BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1);

    writeRepo(
      db,
      "seed",
      mapsFor([]),
      META,
    );

    if (dictionary === "fact_string") {
      db.prepare("INSERT INTO fact_string(id, value) VALUES (?, 'seed')").run(
        boundary,
      );
    }

    else {
      db.prepare("UPDATE fact_file SET id = ? WHERE repo = 'seed'").run(
        boundary,
      );
    }

    const fact = {
      role: "call",
      name: "consume",
      symbol: `${FILE}//consume/call`,
      parent: `${FILE}//owner/function`,
      line: 1,
    } as const;

    writeRepo(
      db,
      "app",
      mapsFor([fact]),
      META,
    );

    assert.deepEqual(readFactsMap(db, "app")[FILE]?.facts, [fact]);

    const ids = db
      .prepare(
        `SELECT id FROM ${dictionary} ${dictionary === "fact_file" ? "WHERE repo = 'app'" : ""} ORDER BY id`,
      )
      .safeIntegers()
      .all() as { id: bigint }[];

    assert.ok(ids.length > 0);
    assert.ok(ids.every(({ id }) => id > boundary));

    db.exec(`
    CREATE TABLE fact_updates(id INTEGER);
    CREATE TRIGGER observe_fact_update AFTER UPDATE ON fact_data
    BEGIN INSERT INTO fact_updates VALUES (NEW.id); END;
  `);

    writeRepo(
      db,
      "app",
      mapsFor([fact]),
      META,
      { files: [], resolve: [FILE], edges: [], exports: [], blame: [] },
    );

    assert.deepEqual(readFactsMap(db, "app")[FILE]?.facts, [fact]);
    assert.deepEqual(db.prepare("SELECT * FROM fact_updates").all(), []);
  });
}
