import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { openIndex, readParsedFiles } from "../store.ts";
import { fixture, saveFixture, payloadOf } from "./fixture.ts";

export function readsLazyMetadata(): void {
  fixture((root, database) => {
    const db = openIndex(database);

    try {
      const expected = saveFixture(db, root).get("entry.ts")!;
      const payload = payloadOf(db);
      const headerEnd = 9 + payload.readUInt32LE(5);

      const brokenBody = Buffer.concat([
        payload.subarray(0, headerEnd),
        Buffer.from([255, 255]),
      ]);

      const replace = db.prepare(
        "UPDATE file_parse SET payload = ? WHERE repo = ? AND file = ?",
      );

      replace.run(
        brokenBody,
        "app",
        "entry.ts",
      );

      const metadata = readParsedFiles(
        db,
        "app",
        { metadataOnly: true },
      ).get("entry.ts")!;

      assert.deepEqual(metadata.imports, expected.imports);
      assert.deepEqual(metadata.draft, expected.draft);
      assert.equal(metadata.contentHash, expected.contentHash);
      assert.ok(expected.references);
      assert.deepEqual(metadata.references, expected.references);
      assert.throws(() => metadata.facts, /Не удалось распаковать/);
      assert.throws(() => metadata.scopes, /Не удалось распаковать/);

      const compatible = { ...expected };
      delete compatible.references;

      const legacy = Buffer.concat([
        Buffer.from("STPC"),
        Buffer.from([1]),
        deflateRawSync(JSON.stringify(compatible)),
      ]);

      replace.run(
        legacy,
        "app",
        "entry.ts",
      );

      assert.deepEqual(readParsedFiles(db, "app").get("entry.ts"), compatible);

      assert.deepEqual(
        readParsedFiles(
          db,
          "app",
          { metadataOnly: true },
        ).get("entry.ts"),
        compatible,
      );
    }

    finally {
      db.close();
    }
  });
}
