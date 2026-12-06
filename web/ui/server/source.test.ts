import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, mock } from "node:test";
import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";
import { applySchema } from "../../../src/sqlite/schema.ts";
import { readSource, readSourceBatch } from "./source.ts";

it("reads bounded UTF-8 ranges with correct line numbers and invalidates the byte index after edits", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "source-range-"));
  const file = path.join(dir, "a.ts");

  const lines = Array.from(
    { length: 1001 },
    (_, index) => `${index + 1}: привет 🙂 ${"я".repeat(50)}`,
  );

  fs.writeFileSync(file, lines.join("\n"));
  const db = new Database(":memory:");
  sqliteVec.load(db);
  applySchema(db);

  try {
    db.exec("INSERT INTO repo (name, root, at) VALUES ('a', '/a', '')");

    db.prepare(
      "INSERT INTO file (repo, id, abs_path, size) VALUES ('a', 'a.ts', ?, 1)",
    ).run(file);

    const first = readSource(
      db,
      "a",
      "a.ts",
      null,
      "full",
    );

    assert.equal(first.text, lines.slice(0, 200).join("\n"));
    assert.equal(first.totalLines, 1001);
    assert.equal(first.endLine, 200);
    assert.equal(first.nextStart, 201);

    const reads = mock.method(fs, "readSync");

    const next = readSource(
      db,
      "a",
      "a.ts",
      null,
      null,
      "201",
      "200",
    );

    assert.equal(next.text, lines.slice(200, 400).join("\n"));
    assert.equal(next.startLine, 201);

    assert.equal(
      reads.mock.calls.length,
      1,
      "a cached line index reads only the requested bytes",
    );

    reads.mock.restore();

    const beyond = readSource(
      db,
      "a",
      "a.ts",
      null,
      null,
      "99999",
      "200",
    );

    assert.equal(beyond.startLine, 1001);
    assert.equal(beyond.text, lines[1000]);
    assert.equal(beyond.nextStart, null);

    const window = readSource(
      db,
      "a",
      "a.ts",
      "1001",
      null,
    );

    assert.equal(window.startLine, 992);
    assert.equal(window.text.split("\n").length, 10);

    assert.equal(
      readSource(
        db,
        "a",
        "a.ts",
        null,
        null,
        "1",
        "9999",
      ).endLine,
      500,
    );

    const firstLine = `${" ".repeat(64 * 1024 - 1)}🎨\r\n`;
    const lastLine = "🙂 foo()";
    fs.writeFileSync(file, firstLine + lastLine);

    const places = readSourceBatch(db, [
      {
        id: 1,
        repo: "a",
        file: "a.ts",
        line: 2,
        nameOffset: firstLine.length + 3,
      },
      {
        id: 2,
        repo: "a",
        file: "a.ts",
        line: 2,
        nameOffset: firstLine.length + lastLine.length,
      },
    ]);

    assert.equal(places.get(1)?.column, 4);
    assert.equal(places.get(2)?.column, undefined);
    assert.equal(places.get(2)?.source?.text, firstLine + lastLine);

    fs.writeFileSync(file, "изменён\r\n");

    const changed = readSource(
      db,
      "a",
      "a.ts",
      null,
      null,
      "201",
      "200",
    );

    assert.equal(changed.totalLines, 2);
    assert.equal(changed.startLine, 1);
    assert.equal(changed.text, "изменён\r\n");
    fs.writeFileSync(file, "");

    const empty = readSource(
      db,
      "a",
      "a.ts",
      null,
      null,
    );

    assert.equal(empty.text, "");
    assert.equal(empty.totalLines, 1);
    assert.equal(empty.nextStart, null);
  }

  finally {
    mock.restoreAll();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
