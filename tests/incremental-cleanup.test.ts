import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildSnapshotWork } from "../src/code-index/run/snapshot/run.ts";
import { persistRoot } from "../src/code-index/run/pipeline/persist.ts";
import {
  openIndex,
  readLibs,
  readPublication,
  readRepo,
} from "../src/sqlite/store.ts";

for (const extension of ["js", "ts"]) {
  test(`deleting and restoring the last ${extension} source updates all layers and unused libraries`, async () => {
    const temporary = fs.mkdtempSync(
      path.join(os.tmpdir(), "symboltrail-cleanup-audit-"),
    );

    const root = path.join(temporary, "app");
    const dependency = path.join(temporary, "node_modules/typed-lib");
    const dbPath = path.join(temporary, "index.sqlite");
    fs.mkdirSync(root);
    fs.mkdirSync(dependency, { recursive: true });

    fs.writeFileSync(
      path.join(dependency, "package.json"),
      JSON.stringify({ name: "typed-lib", types: "index.d.ts" }),
    );

    fs.writeFileSync(
      path.join(dependency, "index.d.ts"),
      "export function pick(value: number): number;\n",
    );

    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          types: [],
          module: "node16",
          moduleResolution: "node16",
        },
      }),
    );

    const file = path.join(root, `use.${extension}`);

    fs.writeFileSync(
      file,
      "import { pick } from 'typed-lib';\nexport const use = () => pick(1);\n",
    );

    const db = openIndex(dbPath);

    async function write() {
      const work = await buildSnapshotWork({ path: root, name: "app", dbPath });

      await persistRoot(
        db,
        "app",
        root,
        work.fileMap,
        null,
        { path: root },
        undefined,
        work.factsMap,
        {
          configuration: work.configuration,
          quiet: work.quiet,
          plan: work.plan ?? undefined,
          git: work.git,
          syntax: work.syntax,
        },
      );

      return work;
    }

    try {
      await write();

      assert.equal(
        db.prepare("SELECT count(*) FROM lib").pluck().get(),
        2,
        "fixture must produce import metadata and the selected signature",
      );

      const libraries = readLibs(db, "app");

      assert.deepEqual(libraries, [
        { pkg: "typed-lib", name: "pick", symbol: "index.d.ts/pick()." },
        {
          pkg: "typed-lib",
          name: "pick",
          signature: "export function pick(value: number): number",
          symbol: "index.d.ts/pick().",
        },
      ]);

      fs.unlinkSync(file);
      const deleted = await write();
      assert.deepEqual(Object.keys(deleted.fileMap), []);

      const counts = Object.fromEntries(
        [
          "file",
          "fact",
          "decl",
          "file_edge",
          "edge_specifier",
          "export",
          "chunk",
          "file_parse",
          "lib",
        ].map((table) => [
          table,
          db.prepare(`SELECT count(*) FROM "${table}"`).pluck().get(),
        ]),
      );

      for (const [table, n] of Object.entries(counts))
        assert.equal(
          n,
          0,
          `${table} must be empty after the last source is deleted`,
        );

      assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);

      fs.writeFileSync(
        file,
        "import { pick } from 'typed-lib';\nexport function restored() { return pick(2); }\n",
      );

      await write();
      assert.equal(db.prepare("SELECT count(*) FROM lib").pluck().get(), 2);
      assert.deepEqual(readLibs(db, "app"), libraries);
      const snapshot = readRepo(db, "app")!;
      assert.deepEqual(Object.keys(snapshot.fileMap), [`use.${extension}`]);

      assert(
        snapshot.factsMap[`use.${extension}`]!.facts.some(
          (fact) => fact.name === "restored",
        ),
      );

      assert(
        snapshot.chunkMap.chunks.some((chunk) =>
          chunk.text.includes("restored"),
        ),
      );

      const publication = readPublication(db);
      assert.equal((await write()).quiet, true);
      assert.equal(readPublication(db), publication);
    }

    finally {
      db.close();
      fs.rmSync(temporary, { recursive: true, force: true });
    }
  });
}
