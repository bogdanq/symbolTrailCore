import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, mock } from "node:test";
import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";
import { applySchema } from "../../../src/sqlite/schema.ts";
import { parsePageQuery } from "./page.ts";
import { readPlaces } from "./symbol-places.ts";

it("keeps ids and call positions across a page boundary and reads each source once per batch", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "place-page-"));
  const file = path.join(dir, "calls.js");
  fs.writeFileSync(file, Array.from({ length: 61 }, () => "foo()").join("; "));
  const db = new Database(":memory:");
  sqliteVec.load(db);
  applySchema(db);

  try {
    db.exec(
      "INSERT INTO repo (name, root, at) VALUES ('a', '/a', ''), ('b', '/b', '')",
    );

    db.prepare(
      "INSERT INTO file (repo, id, abs_path, size) VALUES ('b', 'calls.js', ?, 100)",
    ).run(file);

    const insert =
      db.prepare(`INSERT INTO fact (repo, file, line, role, name, symbol, origin_repo, origin_file, origin_symbol, args_json)
      VALUES ('b', 'calls.js', 1, 'call', 'foo', 'local', 'a', 'decl.js', 'foo', '["value"]')`);

    for (let index = 0; index < 61; index += 1) insert.run();

    const spy = mock.method(fs, "openSync");
    const ids: number[] = [];

    for (let page = 0; page < 4; page += 1) {
      const result = readPlaces(
        db,
        "a",
        "decl.js",
        "foo",
        parsePageQuery(
          new URLSearchParams({ pageSize: "20", page: String(page) }),
        ),
      );

      assert.equal(result.total, 61);
      assert.equal(result.items[0]?.position, page * 20);
      assert.equal(result.items[0]?.nth, page * 20);
      assert.equal(result.items[0]?.repo, "b");
      assert.equal(result.items[0]?.source?.startLine, 1);
      assert.equal(result.items[0]?.sourceError, null);
      ids.push(...result.items.map((item) => item.id));
    }

    assert.equal(new Set(ids).size, 61);

    assert.equal(
      spy.mock.calls.filter((call) => call.arguments[0] === file).length,
      4,
    );

    spy.mock.restore();
    fs.unlinkSync(file);

    const missing = readPlaces(
      db,
      "a",
      "decl.js",
      "foo",
      parsePageQuery(new URLSearchParams()),
    );

    assert.equal(missing.items[0]?.source, null);
    assert.match(missing.items[0]?.sourceError ?? "", /ENOENT/);
  }

  finally {
    mock.restoreAll();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
