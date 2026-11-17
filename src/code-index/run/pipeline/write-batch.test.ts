import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import Database from "better-sqlite3";
import type { IndexDb } from "../../../sqlite/store.ts";
import { openIndexRead, sqlFactsOfFile } from "../../../sqlite/store.ts";
import { runIndex } from "./index.ts";

it("строит индексы после всех восьми репозиториев и сохраняет их при инкрементальном обновлении", async (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "index-write-batch-"));
  const exec = Database.prototype.exec;
  let analyses = 0;
  let dropped = 0;
  const createdAt: number[] = [];

  context.mock.method(
    Database.prototype,
    "exec",
    function (this: IndexDb, sql: string) {
      if (sql === "ANALYZE fact_data") analyses += 1;

      if (sql.startsWith("DROP INDEX fact_")) dropped += 1;

      if (dropped > 0 && sql.startsWith("CREATE INDEX fact_")) {
        createdAt.push(
          this.prepare<[], { n: number }>(
            "SELECT count(*) AS n FROM repo",
          ).get()!.n,
        );
      }

      return exec.call(this, sql);
    },
  );

  try {
    const roots = Array.from({ length: 8 }, (_, index) => ({
      name: `repo${index}`,
      path: path.join(root, `repo${index}`),
    }));

    for (const item of roots) fs.mkdirSync(item.path);

    for (const rebuild of [false, true]) {
      dropped = 0;
      createdAt.length = 0;

      await runIndex(
        roots,
        "batch",
        { cwd: root, rebuild, writeCatalog: false },
      );

      assert.ok(dropped > 0);
      assert.equal(createdAt.length, dropped);
      assert.ok(createdAt.every((count) => count === roots.length));
    }

    assert.equal(analyses, 2);
    dropped = 0;
    createdAt.length = 0;
    const source = path.join(roots[0]!.path, "new.js");
    fs.writeFileSync(source, "export const value = 1;\n");

    await runIndex(
      roots,
      "batch",
      {
        cwd: root,
        writeCatalog: false,
        changedPaths: [source],
      },
    );

    assert.equal(dropped, 0);
    assert.equal(createdAt.length, 0);
    assert.equal(analyses, 2);

    const reader = openIndexRead(
      path.join(root, ".SymbolTrail/db/batch/index.sqlite"),
    );

    try {
      assert.ok(
        sqlFactsOfFile({ db: reader, repo: "repo0" }, "new.js").some(
          (fact) => fact.name === "value",
        ),
      );
    }

    finally {
      reader.close();
    }
  }

  finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
