/** Loop/catch bindings проходят синтаксический кэш, IPC и публикацию фактов. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { pathToFileURL } from "node:url";
import { buildFileGraph } from "../../file-graph/build.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { buildFactsMap } from "../../fact-graph/builder/build.ts";
import type { Fact } from "../../fact-graph/model/types.ts";
import {
  openIndex,
  openIndexRead,
  readFactsMap,
  readParsedFiles,
  sqlDeclBySymbol,
  writeRepo,
} from "../../../sqlite/store.ts";
import { preparsedOf } from "../snapshot/work.ts";
import { buildFactsMapsInParallel } from "./resolve.ts";

const SOURCE = `const ref = "outer";
const error = "outer";
export function sample(items) {
  for (const { ref, nested: [item = ref], ...rest } of items) {
    insideLoop(ref, item, rest);
  }
  afterLoop(ref);
  for (let key in items) insideKeys(key);
  for (const [head, ...tail] of items) insideArray(head, tail);
  try { fail(); } catch ({ message: error, ...details }) {
    insideCatch(error, details);
  }
  afterCatch(error);
  try { fail(); } catch (error) { plainCatch(error); }
}`;

function assertBindings(file: string, facts: readonly Fact[]): void {
  const cases = [
    ["ref", 'ref = "outer"', ["afterLoop(ref)"]],
    ["ref", "ref, nested:", ["item = ref", "insideLoop(ref, item, rest)"]],
    ["item", "item = ref", ["insideLoop(ref, item, rest)"]],
    ["rest", "rest } of", ["insideLoop(ref, item, rest)"]],
    ["key", "key in items", ["insideKeys(key)"]],
    ["head", "head, ...tail", ["insideArray(head, tail)"]],
    ["tail", "tail] of", ["insideArray(head, tail)"]],
    ["error", 'error = "outer"', ["afterCatch(error)"]],
    ["error", "error, ...details", ["insideCatch(error, details)"]],
    ["details", "details })", ["insideCatch(error, details)"]],
    ["error", "error) { plainCatch", ["plainCatch(error)"]],
  ] as const;

  for (const [name, declarationText, references] of cases) {
    const position = SOURCE.indexOf(declarationText);
    assert.ok(position >= 0, declarationText);

    const declaration = facts.find(
      (fact) =>
        fact.role === "decl" &&
        fact.name === name &&
        fact.span_start === position,
    );

    assert.ok(declaration, declarationText);
    assert.equal(declaration.declKind, "variable");

    assert.equal(
      facts.some(
        (fact) =>
          fact.role === "ref" &&
          fact.referenceKind == null &&
          fact.name_start === position,
      ),
      false,
      `binding emitted as ref: ${declarationText}`,
    );

    for (const reference of references) {
      const start = SOURCE.indexOf(reference) + reference.lastIndexOf(name);

      const use = facts.find(
        (fact) =>
          fact.role === "ref" &&
          fact.referenceKind == null &&
          fact.name_start === start,
      );

      assert.ok(use, reference);
      assert.deepEqual(use.origin, { file, symbol: declaration.symbol });

      assert.deepEqual(use.originResolution, {
        source: "local",
        target: "binding",
      });
    }
  }
}

for (const extension of ["js", "ts"]) {
  it(`сохраняет bindings циклов и catch при cache → IPC → SQLite (${extension})`, async (test) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "loop-catch-cache-"));
    const file = `entry.${extension}`;
    fs.writeFileSync(path.join(root, file), SOURCE);
    const database = path.join(root, "index.sqlite");
    let db = openIndex(database);

    test.after(() => {
      db.close();
      fs.rmSync(root, { recursive: true, force: true });
    });

    const { fileMap, parsed } = buildFileGraph(
      root,
      createJavascriptPack(root),
    );

    const maps = {
      fileMap,
      factsMap: Object.fromEntries(
        [...parsed].map(([id, row]) => [id, { facts: row.facts }]),
      ),
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
      syntax: Object.fromEntries(parsed),
    };

    writeRepo(
      db,
      "app",
      maps,
      { root, at: "syntax", configuration: {} },
    );

    db.close();
    db = openIndexRead(database);
    const restored = readParsedFiles(db, "app");
    assert.deepEqual(restored, parsed);
    const preparsed = preparsedOf(restored);

    const direct = buildFactsMap(fileMap, {
      preparsed,
      deferTypes: true,
    });

    assertBindings(file, direct[file]!.facts);

    const parallel = await buildFactsMapsInParallel(
      [{ name: "app", path: root, fileMap }],
      { preparsed: { app: preparsed } },
      {
        jobs: 1,
        workerURL: pathToFileURL(
          path.resolve("src/code-index/run/resolve/worker.ts"),
        ),
      },
    );

    const enriched = parallel.app;
    assert.ok(enriched);
    assertBindings(file, enriched[file]!.facts);
    db.close();
    db = openIndex(database);

    writeRepo(
      db,
      "app",
      { ...maps, factsMap: enriched },
      { root, at: "resolved", configuration: {} },
    );

    db.close();
    db = openIndexRead(database);
    const published = readFactsMap(db, "app");
    assert.deepEqual(published, enriched);
    assertBindings(file, published[file]!.facts);

    for (const fact of published[file]!.facts) {
      if (!fact.origin?.symbol || fact.originResolution?.target !== "binding")
        continue;

      const declaration = sqlDeclBySymbol(
        { db, repo: "app" },
        file,
        fact.origin.symbol,
      );

      assert.ok(declaration, `${fact.name} at ${fact.name_start}`);
      assert.equal(declaration.role, "decl");
    }
  });
}
