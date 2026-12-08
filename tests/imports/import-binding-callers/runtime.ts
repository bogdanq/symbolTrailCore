import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { libCards } from "../../../src/code-index/fact-graph";
import { graphFromMaps, indexFromMaps } from "../../../src/mcp-graph/load";
import type { GraphData, QuerySource } from "../../../src/mcp-graph/types";
import {
  openIndex,
  readFileSkeleton,
  readLibs,
  writeRepo,
} from "../../../src/sqlite/store";

export function withStoredCallers(
  graph: GraphData,
  runtime: string,
  run: (source: QuerySource) => void,
): void {
  const root = graph.meta.root;
  const database = path.join(runtime, ".SymbolTrail/db/fixture/index.sqlite");
  const db = openIndex(database);

  try {
    writeRepo(
      db,
      "app",
      {
        fileMap: graph.fileMap,
        factsMap: graph.factsMap,
        libs: libCards(graph.factsMap),
        gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: { chunks: [] },
      },
      { root, at: "import-callers" },
    );

    const stored = graphFromMaps(
      readFileSkeleton(db, "app"),
      {},
      { root, version: "import-callers" },
      { libs: readLibs(db, "app") },
    );

    stored.sql = { db, repo: "app" };
    const sql = indexFromMaps([stored], { root, version: "import-callers" });
    sql.db = db;

    run(sql);
  }

  finally {
    db.close();
  }
}

export function prepareCliRuntime(runtime: string): void {
  fs.cpSync(
    path.resolve("src"),
    path.join(runtime, "src"),
    {
      recursive: true,
      filter: (entry) =>
        !entry.endsWith(".test.ts") && path.basename(entry) !== "README.md",
    },
  );

  fs.symlinkSync(
    path.resolve("node_modules"),
    path.join(runtime, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );

  fs.writeFileSync(path.join(runtime, "package.json"), '{"type":"module"}');
}

export function assertCliCallers(runtime: string, file: string): void {
  for (const name of ["guard", "SymbolFlags", "fs"]) {
    const queries = [
      {
        file,
        symbol: name,
        direction: "incoming",
        ...(name === "guard" ? { line: 1 } : {}),
      },
    ];

    const cli = spawnSync(
      process.execPath,
      [
        "--import",
        path.resolve("node_modules/tsx/dist/loader.mjs"),
        path.join(runtime, "src/mcp-graph/cli/index.ts"),
        `context(${JSON.stringify({ queries })})`,
      ],
      {
        cwd: runtime,
        env: { ...process.env, FILEGRAPH_SET: "fixture" },
        encoding: "utf8",
        timeout: 10_000,
      },
    );

    assert.equal(cli.error, undefined);

    assert.equal(
      cli.status,
      0,
      cli.stderr,
    );

    assert.match(cli.stdout, /^incoming [1-9]\d* files=[1-9]\d*\b/m);
    assert.match(cli.stdout, /^source (?:library|node:fs) · /m);
    assert.doesNotMatch(cli.stdout, /^incoming 0\b/m);
  }
}
