/** Сырые ключи сохраняются в кэше и устаревают вместе с версией разбора. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../code-index/file-graph";
import { createJavascriptPack } from "../code-index/lang";
import {
  openIndex,
  readParsedFiles,
  readStoredRepoState,
  writeRepo,
} from "./store";
import { FILE, META, mapsFor } from "./property-key-fixture";

it("сохраняет сырые property-key и требует повторного разбора старой версии при прежних байтах", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "property-cache-"));
  const source = "const handler = () => {}; const options = { handler };";
  fs.writeFileSync(path.join(directory, FILE), source);
  const db = openIndex(path.join(directory, "index.sqlite"));

  t.after(() => {
    db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const { fileMap, parsed } = buildFileGraph(
    directory,
    createJavascriptPack(directory),
  );

  const syntax = parsed.get(FILE);
  assert.ok(syntax);

  assert.ok(syntax.facts.some((fact) => fact.referenceKind === "property-key"));

  writeRepo(
    db,
    "app",
    {
      ...mapsFor(syntax.facts),
      fileMap,
      syntax: Object.fromEntries(parsed),
    },
    { ...META, root: directory },
  );

  assert.deepEqual(readParsedFiles(db, "app").get(FILE), syntax);
  assert.deepEqual(readStoredRepoState(db, "app")?.parseMissing, []);

  db.prepare("UPDATE file_parse SET version = version - 1").run();

  assert.equal(readParsedFiles(db, "app").has(FILE), false);
  assert.deepEqual(readStoredRepoState(db, "app")?.parseMissing, [FILE]);
});
