import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFactsMap } from "../../../../code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../../code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../../code-index/lang/index.ts";
import {
  openIndex,
  readFileSkeleton,
  writeRepo,
} from "../../../../sqlite/store.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { runCardTool } from "../../../dispatch.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import type { QuerySource } from "../../../types.ts";
import { withFiles } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";

function withIndexedSources(
  files: Record<string, string>,
  run: (sources: QuerySource[]) => Promise<void>,
): Promise<void> {
  return withFiles(files, async (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap);

    const maps = graphFromMaps(
      fileMap,
      factsMap,
      { root },
      { repo: "app" },
    );

    const db = openIndex(":memory:");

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
        { root, at: "declaration-identity" },
      );

      const sqlGraph = {
        ...graphFromMaps(
          readFileSkeleton(db, "app"),
          {},
          { root },
          { repo: "app" },
        ),
        sql: { db, repo: "app" },
      };

      const sql = { ...indexFromMaps([sqlGraph], { root }), db };

      await run([maps, sql]);
    }

    finally {
      db.close();
    }
  });
}

function section(card: string, name: string): string {
  const lines = card.split("\n");

  const start = lines.findIndex((line) =>
    new RegExp(`^${name} \\d+ of \\d+$`).test(line.trim()),
  );

  assert.ok(start >= 0, card);

  const end = lines.findIndex((line, index) => index > start && !line.trim());

  return lines.slice(start, end < 0 ? undefined : end).join("\n");
}

function transition(card: string, prefix: string) {
  const line = card.split("\n").find((entry) => entry.startsWith(prefix));

  assert.ok(line, card);

  const call = parseMcpCall(line.slice(prefix.length));

  assert.ok(!("error" in call), line);

  return call;
}

for (const extension of ["js", "ts"]) {
  const parameter = extension === "ts" ? ": unknown" : "";
  const file = `area/targets.${extension}`;
  const main = `main.${extension}`;

  const caller = (name: string, path: string, local: boolean) => [
    ...(local ? [] : [`import { A, B } from '${path}';`]),
    `export function ${name}(a${parameter}, b${parameter}) {`,
    "  const first = new A();",
    "  const second = new B();",
    "  second.foo(b);",
    "  second.foo(b);",
    "  first.foo(a);",
    "}",
  ];

  it(`map preserves homonymous declaration counts, pages and the first-door address (${extension})`, () =>
    withIndexedSources(
      {
        [file]: [
          "export class A {",
          `  foo(a${parameter}) { return a; }`,
          "}",
          "export class B {",
          `  foo(b${parameter}) { return b; }`,
          "}",
          ...caller(
            "local",
            "",
            true,
          ),
        ].join("\n"),
        [main]: caller(
          "run",
          `./${file}`,
          false,
        ).join("\n"),
      },
      async (sources) => {
        for (const source of sources) {
          const card = await runCardTool(
            source,
            "map",
            { queries: [{ prefix: "area" }] },
          );

          for (const name of ["doors", "inside"]) {
            const text = section(card, name);

            assert.match(text, /\b4 of 4$/m);
            assert.match(text, /^\s+5 foo\s+fanIn=2$/m);
            assert.match(text, /^\s+2 foo\s+fanIn=1$/m);
          }

          const open = transition(card, "open ");

          assert.equal(open.tool, "context");

          assert.deepEqual(open.args, {
            queries: [
              {
                file,
                symbol: "foo",
                line: 5,
                repo: "app",
                direction: "incoming",
              },
            ],
          });

          const opened = await runCardTool(
            source,
            open.tool,
            open.args,
          );

          assert.match(
            opened,
            /^context foo area\/targets\.[jt]s:5:\d+ repo app$/m,
          );

          assert.match(opened, /foo\(b(?:: unknown)?\)/);
          assert.match(opened, /^incoming 4 files=2$/m);

          assert.match(
            opened,
            /^ *area\/targets\.[jt]s\n +local:[^\n]+\n +10:\d+ 11:\d+\b/m,
          );

          assert.match(
            opened,
            /^ *main\.[jt]s\n +run:[^\n]+\n +5:\d+ 6:\d+\b/m,
          );

          setCardLimits(source, { MAP_DOORS: 1 });

          const first = await runCardTool(
            source,
            "map",
            { queries: [{ prefix: "area" }] },
          );

          assert.match(
            section(first, "doors"),
            /foo\s+area\/targets\.[jt]s:5\s+fanIn=2/,
          );

          const next = transition(first, "page ");

          const rest = await runCardTool(
            source,
            next.tool,
            next.args,
          );

          const remaining = section(rest, "doors");

          assert.doesNotMatch(rest, /^selection "doors"/m);

          assert.match(remaining, /(?:^|\s)2 foo\s+fanIn=1$/m);
          assert.doesNotMatch(remaining, /(?:^|\s)5 foo\s+fanIn=2$/m);
        }
      },
    ));

  it(`map opens same-line homonyms by exact declaration identity (${extension})`, () =>
    withIndexedSources(
      {
        [file]: [
          `function takeA(value${parameter}) { return value; }`,
          `function takeB(value${parameter}) { return value; }`,
          `export class A { foo(a${parameter}) { return takeA(a); } } export class B { foo(b${parameter}) { return takeB(b); } }`,
          ...caller(
            "local",
            "",
            true,
          ),
        ].join("\n"),
        [main]: caller(
          "run",
          `./${file}`,
          false,
        ).join("\n"),
      },
      async (sources) => {
        const symbol = `${file}/B//foo/method`;

        for (const source of sources) {
          const card = await runCardTool(
            source,
            "map",
            { queries: [{ prefix: "area" }] },
          );

          const open = transition(card, "open ");

          assert.equal(open.tool, "context");

          assert.deepEqual(open.args, {
            queries: [{ file, symbol, repo: "app", direction: "incoming" }],
          });

          const selected = await runCardTool(
            source,
            "context",
            { queries: [{ file, symbol, repo: "app" }] },
          );

          assert.match(
            selected,
            /^context foo area\/targets\.[jt]s:3:\d+(?:-\d+)? repo app$/m,
          );

          assert.match(selected, /foo\(b(?:: unknown)?\)/);
          assert.match(selected, /^incoming 4 files=\d+$/m);
          assert.match(selected, /→ takeB area\/targets\.[jt]s:2:\d+/);

          assert.doesNotMatch(selected, /→ takeA area\/targets\.[jt]s:1:\d+/);

          const missing = await runCardTool(
            source,
            "context",
            {
              queries: [
                { file, symbol: `${file}/Missing//foo/method`, repo: "app" },
              ],
            },
          );

          assert.doesNotMatch(
            missing,
            /^context foo\s|→ .*take[AB]\/function/m,
          );
        }
      },
    ));
}
