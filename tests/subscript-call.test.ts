import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../src/code-index/file-graph/index.ts";
import { buildFactsMap } from "../src/code-index/fact-graph/index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import { graphFromMaps, indexFromMaps } from "../src/mcp-graph/load.ts";
import { runCardTool } from "../src/mcp-graph/dispatch.ts";
import {
  openIndex,
  readFactsMap,
  readFileSkeleton,
  writeRepo,
} from "../src/sqlite/store.ts";

for (const extension of ["js", "ts"]) {
  it(`resolves literal subscript calls and retains SQL/MCP parity (${extension})`, async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "subscript-call-"));
    const entry = `entry.${extension}`;
    const target = `store.${extension}`;

    const source = `import { Store } from "./${target}";
const obj = new Store();
export function run() {
  const text = "😀";
  obj['save'](); obj["save"]();
  obj?.['save']?.();
  obj[\`save\`]();
  return obj[
    'save'
  ]();
}
export function nested() {
  const registry = { store: obj };
  registry['store']['save']();
  registry['store'].save();
}
function save() { return "unrelated"; }
export function unknown(registry${extension === "ts" ? ": unknown" : ""}, key${extension === "ts" ? ": string" : ""}) {
  return registry[key]['save']();
}`;

    try {
      fs.writeFileSync(path.join(root, entry), source);

      fs.writeFileSync(
        path.join(root, target),
        'export class Store { save() { return "saved"; } }\n',
      );

      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap[entry]!.facts;

      const method = factsMap[target]!.facts.find(
        (fact) => fact.role === "decl" && fact.name === "save",
      )!;

      const calls = facts.filter(
        (fact) => fact.role === "call" && fact.name === "save",
      );

      assert.equal(calls.length, 8);

      for (const call of calls.slice(0, 7)) {
        assert.deepEqual(call.origin, { file: target, symbol: method.symbol });

        assert.deepEqual(call.originResolution, {
          source: "typescript",
          target: "declaration",
        });

        assert.equal(source.slice(call.name_start, call.name_end), "save");
      }

      assert.equal(calls[7]!.object, "registry[key]");
      assert.equal(calls[7]!.origin, undefined);

      const maps = graphFromMaps(
        fileMap,
        factsMap,
        { root },
      );

      const queries = [
        { tool: "callers", query: { file: target, symbol: "save" } },
        { tool: "callees", query: { file: entry, symbol: "run" } },
        { tool: "shape", query: { name: "save" } },
      ];

      const expected = [];

      for (const { tool, query } of queries) {
        expected.push(
          await runCardTool(
            maps,
            tool,
            { queries: [query] },
          ),
        );
      }

      assert.match(expected[0]!, /callers 7/);
      assert.match(expected[1]!, /calls 5/);
      assert.match(expected[0]!, /9:6/);

      const dbPath = path.join(root, "index.sqlite");
      const db = openIndex(dbPath);

      try {
        writeRepo(
          db,
          "app",
          {
            fileMap,
            factsMap,
            gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
            issueMap: { issues: {}, commit_issue: {} },
            chunkMap: { chunks: [] },
          },
          { root, at: "t" },
        );
      }

      finally {
        db.close();
      }

      const reopened = openIndex(dbPath);

      try {
        assert.deepEqual(readFactsMap(reopened, "app"), factsMap);

        const sql = {
          ...graphFromMaps(
            readFileSkeleton(reopened, "app"),
            {},
            { root },
          ),
          sql: { db: reopened, repo: "app" },
        };

        const index = indexFromMaps([sql], { root });
        index.db = reopened;

        for (const [position, { tool, query }] of queries.entries()) {
          assert.equal(
            await runCardTool(
              index,
              tool,
              { queries: [query] },
            ),
            expected[position],
            tool,
          );
        }
      }

      finally {
        reopened.close();
      }
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}
