import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import Database from "better-sqlite3";
import type { IndexDb } from "../../../sqlite/store.ts";
import { runIndex } from "./index.ts";

it("analyzes facts once after rebuilding eight repositories", async (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "index-write-batch-"));
  const previousDirectory = process.cwd();

  const exec = Database.prototype.exec;
  let analyses = 0;

  context.mock.method(
    Database.prototype,
    "exec",
    function (this: IndexDb, sql: string) {
      if (sql === "ANALYZE fact_data") analyses += 1;

      return exec.call(this, sql);
    },
  );

  try {
    const roots = Array.from({ length: 8 }, (_, index) => ({
      name: `repo${index}`,
      path: path.join(root, `repo${index}`),
    }));

    for (const item of roots) fs.mkdirSync(item.path);

    process.chdir(root);

    await runIndex(
      roots,
      "batch",
      { rebuild: true, writeCatalog: false },
    );

    assert.equal(analyses, 1);
  }

  finally {
    process.chdir(previousDirectory);
    fs.rmSync(root, { recursive: true, force: true });
  }
});
