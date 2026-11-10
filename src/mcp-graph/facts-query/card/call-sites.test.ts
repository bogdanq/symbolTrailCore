import { it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  openIndex,
  writeRepo,
  readFileSkeleton,
} from "../../../sqlite/store.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import { runCardTool } from "../../dispatch.ts";
import { decl, fact, project, withFiles } from "./fixture.ts";

it("keeps repeated call occurrences and their AST columns on one line", () =>
  withFiles({ "b.js": "foo(); foo();\n" }, async (root, abs) => {
    const target = decl(
      "a.js",
      "foo",
      1,
    );

    const parent = decl(
      "b.js",
      "bar",
      1,
    );

    const src = project(
      {
        "a.js": [target],
        "b.js": {
          absPath: abs["b.js"],
          facts: [
            parent,
            ...[0, 7].map((offset) =>
              fact(
                "b.js",
                "call",
                "foo",
                1,
                {
                  origin: { file: "a.js", symbol: target.symbol },
                  parent: parent.symbol,
                  name_start: offset,
                  name_end: offset + 3,
                  call_start: offset,
                  call_end: offset + 5,
                },
              ),
            ),
          ],
        },
      },
      root,
    );

    const callers = await runCardTool(
      src,
      "callers",
      { queries: [{ file: "a.js", symbol: "foo" }] },
    );

    const callees = await runCardTool(
      src,
      "callees",
      { queries: [{ file: "b.js", symbol: "bar" }] },
    );

    assert.match(callers, /callers 2/);
    assert.match(callers, /1:1 1:8/);
    assert.match(callees, /calls 2/);
    assert.match(callees, /1:1 1:8/);
  }));

it("prints the name line for a multiline receiver and never guesses an invalid range", () =>
  withFiles({ "b.js": "obj\n  .foo();\n" }, async (root, abs) => {
    const target = decl(
      "a.js",
      "foo",
      1,
    );

    const call = fact(
      "b.js",
      "call",
      "foo",
      1,
      {
        origin: { file: "a.js", symbol: target.symbol },
        object: "obj",
        name_start: 7,
        name_end: 10,
        call_start: 0,
        call_end: 12,
      },
    );

    const src = project(
      {
        "a.js": [target],
        "b.js": { absPath: abs["b.js"], facts: [call] },
      },
      root,
    );

    const text = await runCardTool(
      src,
      "callers",
      { queries: [{ file: "a.js", symbol: "foo" }] },
    );

    assert.match(text, /b\.js:2:4 call foo/);
  }));

it("shows current SQL-backed snippets without freshness markers or hash requirements", () =>
  withFiles(
    { "a.js": "export function foo() {}\n", "b.js": "foo(1); foo(2);\n" },
    async (root, abs) => {
      const target = decl(
        "a.js",
        "foo",
        1,
      );

      const parent = decl(
        "b.js",
        "bar",
        1,
      );

      const graph = project(
        {
          "a.js": { absPath: abs["a.js"], facts: [target] },
          "b.js": {
            absPath: abs["b.js"],
            facts: [
              parent,
              ...[0, 8].map((offset) =>
                fact(
                  "b.js",
                  "call",
                  "foo",
                  1,
                  {
                    origin: { file: "a.js", symbol: target.symbol },
                    parent: parent.symbol,
                    name_start: offset,
                    name_end: offset + 3,
                    call_start: offset,
                    call_end: offset + 6,
                  },
                ),
              ),
            ],
          },
        },
        root,
      );

      const db = openIndex(path.join(root, "index.sqlite"));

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
          { root, at: "t" },
        );

        const sqlGraph = graphFromMaps(
          readFileSkeleton(db, "app"),
          {},
          { root },
        );

        sqlGraph.sql = { db, repo: "app" };
        const index = indexFromMaps([sqlGraph], { root });

        index.db = db;

        const queries = [
          ["callers", { file: "a.js", symbol: "foo" }],
          ["callees", { file: "b.js", symbol: "bar" }],
          ["shape", { name: "foo" }],
          ["dead", { file: "a.js", symbol: "foo" }],
        ] as const;

        for (const [tool, args] of queries) {
          assert.match(
            await runCardTool(
              index,
              tool,
              { queries: [args] },
            ),
            /foo\(1\)/,
          );
        }

        fs.writeFileSync(abs["b.js"]!, "foo(9); foo(8);\n");

        for (const removeHash of [false, true]) {
          if (removeHash)
            db.prepare(
              "UPDATE file SET content_hash = NULL WHERE id = 'b.js'",
            ).run();

          for (const [tool, args] of queries) {
            const text = await runCardTool(
              index,
              tool,
              { queries: [args] },
            );

            assert.match(text, /1:1 1:9/);
            assert.match(text, /foo\(9\); foo\(8\);/);

            assert.doesNotMatch(
              text,
              /source-changed|source-unverified|indexed location/,
            );
          }
        }

        fs.unlinkSync(abs["b.js"]!);

        for (const [tool, args] of queries) {
          const text = await runCardTool(
            index,
            tool,
            { queries: [args] },
          );

          assert.doesNotMatch(
            text,
            /foo\([1289]\)|source-unavailable|indexed location/,
          );
        }
      }

      finally {
        db.close();
      }
    },
  ));

it("uses UTF-16 offsets across CRLF and ignores earlier textual names", () =>
  withFiles({ "b.js": "// foo 😀\r\nfoo(); foo();\r\n" }, async (root, abs) => {
    const code = fs.readFileSync(abs["b.js"]!, "utf8");
    const offset = code.indexOf("foo();");

    const target = decl(
      "a.js",
      "foo",
      1,
    );

    const src = project(
      {
        "a.js": [target],
        "b.js": {
          absPath: abs["b.js"],
          facts: [offset, offset + 7].map((start) =>
            fact(
              "b.js",
              "call",
              "foo",
              2,
              {
                origin: { file: "a.js", symbol: target.symbol },
                name_start: start,
                name_end: start + 3,
                call_start: start,
                call_end: start + 5,
              },
            ),
          ),
        },
      },
      root,
    );

    const text = await runCardTool(
      src,
      "callers",
      { queries: [{ file: "a.js", symbol: "foo" }] },
    );

    assert.match(text, /2:1 2:8/);
  }));

for (const invalid of ["partial", "reversed", "mismatch"] as const) {
  it(`does not infer a textual column for a ${invalid} AST range`, () =>
    withFiles({ "b.js": "foo(); foo();\n" }, async (root, abs) => {
      const target = decl(
        "a.js",
        "foo",
        1,
      );

      const src = project(
        {
          "a.js": [target],
          "b.js": {
            absPath: abs["b.js"],
            facts: [
              fact(
                "b.js",
                "call",
                "foo",
                1,
                {
                  origin: { file: "a.js", symbol: target.symbol },
                  name_start: invalid === "mismatch" ? 4 : 7,
                  ...(invalid !== "partial" && {
                    name_end: invalid === "reversed" ? 6 : 7,
                    call_start: 0,
                    call_end: 12,
                  }),
                },
              ),
            ],
          },
        },
        root,
      );

      const text = await runCardTool(
        src,
        "callers",
        { queries: [{ file: "a.js", symbol: "foo" }] },
      );

      assert.doesNotMatch(
        text,
        /invalid-call-range|source-mismatch|indexed location/,
      );

      assert.doesNotMatch(text, /b\.js:1:\d/);
    }));
}
