import assert from "node:assert/strict";
import { openIndex, readParsedFiles, readStoredRepoState } from "../store.ts";
import { fixture, saveFixture, payloadOf } from "./fixture.ts";

export function preservesCompressedSyntax(): void {
  fixture((root, database) => {
    let db = openIndex(database);

    try {
      const expected = saveFixture(db, root);
      const payload = payloadOf(db);
      const json = JSON.stringify(expected.get("entry.ts"));

      assert.ok(payload.byteLength < Buffer.byteLength(json) / 2);
      assert.deepEqual(readParsedFiles(db, "app"), expected);
      assert.deepEqual(readStoredRepoState(db, "app")!.parseMissing, []);
      db.close();
      db = openIndex(database);

      assert.deepEqual(readParsedFiles(db, "app"), expected);
      assert.ok(Buffer.isBuffer(payloadOf(db)));
    }

    finally {
      db.close();
    }
  });
}
