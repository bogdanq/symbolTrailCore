import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts } from "../../../../code-index/lang/index.ts";
import {
  openIndex,
  readFileSkeleton,
  writeRepo,
} from "../../../../sqlite/store.ts";
import { runCardTool } from "../../../dispatch.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import { project, withFiles } from "../fixture.ts";

const CALLS = "alpha(); alpha(); alpha(); beta(); beta(); gamma();";

it("groups nonadjacent map declarations with ranges and SQLite parity", () => {
  const sources = {
    "src/a.js": [
      "function alpha() {",
      "  return 1;",
      "}",
      "",
      "function gamma() {",
      "  return 3;",
      "}",
    ].join("\n"),
    "src/b.js": "function beta() {\n  return 2;\n}",
    "src/inside.js": CALLS,
    "outside.js": CALLS,
  };

  return withFiles(sources, async (root, abs) => {
    const files = Object.fromEntries(
      Object.entries(sources).map(([file, code]) => [
        file,
        { facts: extractFacts(code, file).facts, absPath: abs[file] },
      ]),
    );

    const targets = new Map(
      Object.entries(files).flatMap(([file, { facts }]) =>
        facts
          .filter((fact) => fact.role === "decl")
          .map((fact) => [fact.name, { file, symbol: fact.symbol }] as const),
      ),
    );

    for (const { facts } of Object.values(files)) {
      for (const fact of facts) {
        if (fact.role === "call") fact.origin = targets.get(fact.name);
      }
    }

    const graph = project(files, root);
    const db = openIndex(":memory:");

    try {
      writeRepo(
        db,
        "app",
        {
          fileMap: graph.fileMap,
          factsMap: graph.factsMap,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root, at: "map-grouping" },
      );

      const stored = graphFromMaps(
        readFileSkeleton(db, "app"),
        {},
        graph.meta,
      );

      stored.sql = { db, repo: "app" };

      const sql = indexFromMaps([stored], graph.meta);
      sql.db = db;
      sql.dbPath = ":memory:";

      const args = { queries: [{ prefix: "src" }] };

      const memoryText = await runCardTool(
        graph,
        "map",
        args,
      );

      const sqlText = await runCardTool(
        sql,
        "map",
        args,
      );

      assert.equal(sqlText, memoryText);

      for (const section of ["doors", "inside"]) {
        const body = memoryText
          .split(`\n${section} 3 of 3\n`)[1]
          ?.split("\n\n")[0];

        assert.equal(
          body,
          [
            "  src/a.js",
            "    1-3 alpha   fanIn 3",
            "    5-7 gamma   fanIn 1",
            "  beta   src/b.js:1-3   fanIn 2",
          ].join("\n"),
          memoryText,
        );

        assert.match(
          memoryText,
          new RegExp(
            `selection "${section}" · total 3 · start 0 · shown 3 · remaining 0 · complete`,
          ),
        );
      }

      assert.doesNotMatch(memoryText, /(?:src\/a\.js:|^\s+:1-3)/m);
    }

    finally {
      db.close();
    }
  });
});
