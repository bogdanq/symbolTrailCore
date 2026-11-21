import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { it } from "node:test";
import { readRepo, readStoredRepoState } from "../../src/sqlite/store.ts";
import { fixture } from "../helpers/publication-version.ts";

for (const mode of ["full", "incremental"]) {
  it(`keeps computed hash/stat/HEAD after source and HEAD change before ${mode} write`, async (test) => {
    const input = fixture(test);

    if (mode === "incremental") {
      input.put("seed");
      await input.build();
    }

    const text = input.put("versionA");
    const hash = createHash("sha256").update(text).digest("hex");
    const stamp = fs.statSync(input.file, { bigint: true });
    const head = input.git("rev-parse", "HEAD");

    await input.build(async () => {
      input.put("versionB");
      assert.notEqual(input.git("rev-parse", "HEAD"), head);
    });

    const db = input.open();

    try {
      const state = readStoredRepoState(db, "app")!;
      assert.equal(state.headSha, head);
      assert.equal(state.files["index.ts"]!.contentHash, hash);
      assert.equal(state.files["index.ts"]!.size, Buffer.byteLength(text));
      assert.equal(state.files["index.ts"]!.mtimeNs, stamp.mtimeNs.toString());
      const saved = readRepo(db, "app")!;
      const facts = saved.factsMap["index.ts"]!.facts;

      assert.ok(
        facts.some((fact) => fact.role === "decl" && fact.name === "versionA"),
      );

      assert.equal(
        facts.some((fact) => fact.name === "versionB"),
        false,
      );

      assert.ok(
        saved.chunkMap.chunks.some((chunk) => chunk.text.includes("versionA")),
      );

      assert.equal(
        saved.chunkMap.chunks.some((chunk) => chunk.text.includes("versionB")),
        false,
      );

      const syntax = db
        .prepare(
          "SELECT content_hash FROM file_parse WHERE repo = 'app' AND file = 'index.ts'",
        )
        .get() as { content_hash: string };

      assert.equal(syntax.content_hash, hash);
    }

    finally {
      db.close();
    }
  });
}
