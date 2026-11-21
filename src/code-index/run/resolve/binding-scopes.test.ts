/** Области из синтаксического кэша доходят до отдельного семантического процесса. */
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
  readParsedFiles,
  writeRepo,
} from "../../../sqlite/store.ts";
import { preparsedOf } from "../snapshot/work.ts";
import { buildFactsMapsInParallel } from "./resolve.ts";

for (const extension of ["js", "ts"]) {
  it(`сохраняет точные block bindings при cache → IPC (${extension})`, async (test) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "binding-pipeline-"));
    const file = `entry.${extension}`;

    const source = `const value = "outer";
export function sample() {
  if (enabled) {
    const value = "inner";
    consume(value);
  }
  consume(value);
}`;

    fs.writeFileSync(path.join(root, file), source);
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
      { root, at: "test", configuration: {} },
    );

    db.close();
    db = openIndexRead(database);
    const restored = readParsedFiles(db, "app");
    const preparsed = preparsedOf(restored);

    const direct = buildFactsMap(fileMap, {
      preparsed,
      deferTypes: true,
    });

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

    for (const result of [direct, parallel.app]) {
      const facts = result?.[file]?.facts;
      assert.ok(facts);

      const declarations = facts.filter(
        (fact) => fact.role === "decl" && fact.name === "value",
      );

      const uses = facts.filter(
        (fact) => fact.role === "ref" && fact.name === "value",
      );

      assert.equal(declarations.length, 2);
      assert.equal(uses.length, 2);

      const expected: Fact[] = [declarations[1]!, declarations[0]!];

      for (const [index, use] of uses.entries()) {
        assert.deepEqual(use.origin, {
          file,
          symbol: expected[index]!.symbol,
        });

        assert.deepEqual(use.originResolution, {
          source: "local",
          target: "binding",
        });
      }
    }
  });
}
