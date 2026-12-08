import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFactsMap } from "../../../../code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../../code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../../code-index/lang/index.ts";
import { openIndex, writeRepo } from "../../../../sqlite/store.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { collectDelivery as runCardTool } from "../../../context-delivery-fixture.ts";
import { graphFromMaps } from "../../../load.ts";
import type { QuerySource } from "../../../types.ts";
import { withFiles } from "../fixture.ts";
import { mapsOf, sqlIndex } from "./sql-fixture.ts";

function withIndexedSources(
  files: Record<string, string>,
  run: (sources: readonly QuerySource[]) => Promise<void>,
  legacyExports = false,
): Promise<void> {
  return withFiles(files, async (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap);

    if (legacyExports) {
      for (const node of Object.values(fileMap)) {
        for (const site of Object.values(node.exports)) delete site.offset;
      }
    }

    const graph = graphFromMaps(
      fileMap,
      factsMap,
      { root },
    );

    const db = openIndex(":memory:");

    try {
      writeRepo(
        db,
        "app",
        mapsOf(graph),
        { root, at: "declaration-identity" },
      );

      const sql = sqlIndex(db, root);
      graph.meta.version = sql.meta.version;
      await run([graph, sql]);
    }

    finally {
      db.close();
    }
  });
}

for (const extension of ["js", "ts"]) {
  it(`opens literal method declarations by their property names (${extension})`, () =>
    withIndexedSources(
      {
        [`methods.${extension}`]: `const key = "dynamic";
export class Worker {
  ["run"]() {}
  'finish'() {}
  [key]() {}
}`,
        [`use.${extension}`]: `import { Worker } from "./methods.${extension}";
const worker = new Worker();
worker.run();
worker["run"]();
worker.finish();
worker["finish"]();`,
      },
      async (sources) => {
        for (const source of sources) {
          for (const [symbol, line, signature] of [
            ["run", 3, '["run"]()'],
            ["finish", 4, "'finish'()"],
          ] as const) {
            const text = await runCardTool(
              source,
              "context",
              { queries: [{ file: `methods.${extension}`, symbol, line }] },
            );

            assert.ok(
              text.startsWith(`context ${symbol} methods.${extension}:${line}`),
              text,
            );

            assert.ok(text.split("\n")[1] === signature, text);
            assert.match(text, /^incoming 2 files=\d+$/m);
            assert.ok(text.includes(`call worker.${symbol} ·`), text);

            assert.ok(text.includes(` use.${extension}\n`), text);
          }

          const dynamic = await runCardTool(
            source,
            "context",
            {
              queries: [
                { file: `methods.${extension}`, symbol: "[key]", line: 5 },
              ],
            },
          );

          assert.ok(
            dynamic.startsWith(`context [key] methods.${extension}:5`),
            dynamic,
          );
        }
      },
    ));

  it(`opens an aliased local export from its file declaration list (${extension})`, () =>
    withIndexedSources(
      {
        [`a.${extension}`]: [
          "function local() {",
          "  return 1;",
          "}",
          "export { local as renamed };",
          "",
        ].join("\n"),
        [`use.${extension}`]: `import { renamed } from "./a.${extension}";\nrenamed();\n`,
      },
      async (sources) => {
        for (const source of sources) {
          const text = await runCardTool(
            source,
            "context",
            { queries: [{ file: `a.${extension}` }] },
          );

          const open = text
            .split("\n")
            .find((line) => line.trimStart().startsWith("open "));

          assert.ok(open, text);

          const parsed = parseMcpCall(open.trim().slice(5));

          assert.ok(!("error" in parsed));

          const consumers = await runCardTool(
            source,
            parsed.tool,
            parsed.args,
          );

          assert.match(text, /local.*fanIn=1 testCall=0/);
          assert.match(consumers, /^incoming 4 files=2$/m);
          assert.match(consumers, new RegExp(`use\\.${extension}`));
        }
      },
    ));

  it(`keeps a nested local namesake out of export metrics and opens the exact export (${extension})`, () =>
    withIndexedSources(
      {
        [`a.${extension}`]: [
          "export function foo() {",
          "  function foo() {",
          '    return "local";',
          "  }",
          "",
          "  return foo();",
          "}",
          "",
        ].join("\n"),
        [`use.${extension}`]: `import { foo } from "./a.${extension}";\nfoo();\n`,
      },
      async (sources) => {
        for (const source of sources) {
          const text = await runCardTool(
            source,
            "context",
            { queries: [{ file: `a.${extension}` }] },
          );

          const opens = text
            .split("\n")
            .filter((line) => line.trimStart().startsWith("open "));

          assert.equal(
            opens.length,
            1,
            text,
          );

          assert.equal(
            text.match(/fanIn=1 testCall=0/g)?.length,
            1,
            text,
          );

          const parsed = parseMcpCall(opens[0]!.trim().slice(5));

          assert.ok(!("error" in parsed));

          assert.notEqual(
            (parsed.args.queries as [{ symbol: string }])[0].symbol,
            "foo",
            text,
          );

          const consumers = await runCardTool(
            source,
            parsed.tool,
            parsed.args,
          );

          assert.match(consumers, /^incoming 2 files=1$/m);
          assert.match(consumers, new RegExp(`use\\.${extension}`));
          assert.doesNotMatch(consumers, /\[SOURCE\] a\.[jt]s/);
        }
      },
    ));

  it(`keeps a legacy multiline arrow export reachable without a saved offset (${extension})`, () =>
    withIndexedSources(
      {
        [`a.${extension}`]: [
          "export const foo =",
          "  () => {",
          "    return 1;",
          "  };",
          "",
        ].join("\n"),
        [`use.${extension}`]: `import { foo } from "./a.${extension}";\nfoo();\n`,
      },
      async (sources) => {
        for (const source of sources) {
          const text = await runCardTool(
            source,
            "context",
            { queries: [{ file: `a.${extension}` }] },
          );

          assert.match(text, /fanIn=1 testCall=0/);

          assert.match(text, /open context.*symbol: "foo"/);
        }
      },
      true,
    ));
}
