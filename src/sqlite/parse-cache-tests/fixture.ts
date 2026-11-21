import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildFileGraph } from "../../code-index/file-graph";
import { createJavascriptPack } from "../../code-index/lang";
import { writeRepo, type IndexDb } from "../store.ts";

export function fixture(run: (root: string, database: string) => void): void {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "parse-cache-"));
  const root = path.join(directory, "source");
  const database = path.join(directory, "index.sqlite");

  fs.mkdirSync(root);

  fs.writeFileSync(
    path.join(root, "entry.ts"),
    [
      'import { target } from "./target";',
      ...Array.from(
        { length: 100 },
        (_, index) => `export function call${index}() { return target(); }`,
      ),
    ].join("\n"),
  );

  fs.writeFileSync(
    path.join(root, "target.js"),
    "export function target() { return 'данные'; }\n",
  );

  try {
    run(root, database);
  }

  finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

export function saveFixture(db: IndexDb, root: string) {
  const { fileMap, parsed } = buildFileGraph(root, createJavascriptPack(root));

  writeRepo(
    db,
    "app",
    {
      fileMap,
      factsMap: Object.fromEntries(
        [...parsed].map(([id, row]) => [id, { facts: row.facts }]),
      ),
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
      syntax: Object.fromEntries(parsed),
    },
    { root, at: "one", configuration: {} },
  );

  return parsed;
}

export function payloadOf(db: IndexDb): Buffer {
  const row = db
    .prepare("SELECT payload FROM file_parse WHERE repo = ? AND file = ?")
    .get("app", "entry.ts") as { payload: unknown };

  assert.ok(Buffer.isBuffer(row.payload));

  return row.payload;
}
