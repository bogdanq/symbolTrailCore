import assert from "node:assert/strict";
import { openIndex, readParsedFiles, readStoredRepoState } from "../store.ts";
import { fixture, saveFixture } from "./fixture.ts";

export function filtersStaleCache(): void {
  fixture((root, database) => {
    const db = openIndex(database);

    try {
      const expected = saveFixture(db, root);
      const old = expected.get("entry.ts")!;

      db.prepare(
        "UPDATE file_parse SET content_hash = ? WHERE repo = ? AND file = ?",
      ).run(
        "stale",
        "app",
        "entry.ts",
      );

      assert.equal(readParsedFiles(db, "app").has("entry.ts"), false);

      assert.deepEqual(
        readParsedFiles(
          db,
          "app",
          { allowStale: true },
        ).get("entry.ts"),
        old,
      );

      db.prepare(
        "UPDATE file_parse SET payload = ?, version = version - 1 WHERE repo = ? AND file = ?",
      ).run(
        Buffer.from("invalid"),
        "app",
        "entry.ts",
      );

      assert.equal(
        readParsedFiles(
          db,
          "app",
          { allowStale: true },
        ).has("entry.ts"),
        false,
      );

      assert.deepEqual(readStoredRepoState(db, "app")!.parseMissing, [
        "entry.ts",
      ]);
    }

    finally {
      db.close();
    }
  });
}
