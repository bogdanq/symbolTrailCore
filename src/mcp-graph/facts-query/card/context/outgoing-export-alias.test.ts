import { sourceRows } from "../../../source-assertion-fixture.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFactsMap } from "../../../../code-index/fact-graph/index.ts";
import { buildFileGraph } from "../../../../code-index/file-graph/index.ts";
import { createJavascriptPack } from "../../../../code-index/lang/index.ts";
import { openIndex, writeRepo } from "../../../../sqlite/store.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { collectDelivery } from "../../../context-delivery-fixture.ts";
import { graphFromMaps } from "../../../load.ts";
import { ageCardCache } from "../../model-cache.ts";
import { withFiles } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";
import { mapsOf, sqlIndex } from "../context/sql-fixture.ts";

for (const extension of ["js", "ts"]) {
  it(`keeps the resolved declaration through barrel aliases and pages (${extension})`, () => {
    const host = `host.${extension}`;
    const barrel = `barrel.${extension}`;

    const sources = {
      [host]: [
        "function first(value) {",
        "  return value;",
        "}",
        "",
        "function second(value) {",
        "  return value;",
        "}",
        "",
        "function host(before, after) {",
        "  first(before);",
        "  second(after);",
        "}",
        "",
        "export { host as namedHost };",
        "",
      ].join("\n"),
      [barrel]: `export { namedHost as publicHost } from "./${host}";\n`,
      [`use.${extension}`]: [
        `import { publicHost } from "./${barrel}";`,
        "",
        "publicHost(1, 2);",
        "",
      ].join("\n"),
    };

    return withFiles(sources, async (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const graph = graphFromMaps(
        fileMap,
        buildFactsMap(fileMap),
        { root },
      );

      const db = openIndex(":memory:");

      try {
        writeRepo(
          db,
          "app",
          mapsOf(graph),
          { root, at: "context-outgoing-export-alias" },
        );

        const sql = sqlIndex(db, root);
        graph.meta.version = sql.meta.version;

        for (const source of [graph, sql]) {
          const direct = await collectDelivery(
            source,
            "context",
            {
              queries: [{ file: host, symbol: "host", direction: "outgoing" }],
            },
          );

          const args = {
            queries: [
              { file: barrel, symbol: "publicHost", direction: "outgoing" },
            ],
          };

          const aliased = await collectDelivery(
            source,
            "context",
            args,
          );

          assert.match(direct, /^outgoing 2$/m);

          assert.match(
            direct,
            /10:\d+ call first · args before · → first host\.[jt]s:1/,
          );

          assert.match(
            direct,
            /11:\d+ call second · args after · → second host\.[jt]s:5/,
          );

          assert.equal(aliased, direct);

          setCardLimits(source, { CONTEXT_OUTGOING_LIST: 1 });

          const first = await collectDelivery(
            source,
            "context",
            args,
          );

          assert.match(first, /selection\b 0\+1\/2 partial/m);
          assert.match(first, /call first · args before/);

          const tail = first
            .split("\n")
            .find((line) => line.startsWith("page "));

          assert.ok(tail, first);

          const continuation = parseMcpCall(tail.slice(5));

          assert.ok(!("error" in continuation), tail);
          ageCardCache(source, 0);

          const rest = await collectDelivery(
            source,
            continuation.tool,
            continuation.args,
          );

          assert.match(rest, /^outgoing 2$/m);
          assert.match(rest, /call second · args after/);

          assert.doesNotMatch(
            sourceRows(rest).join("\n"),
            /^9 +function host/m,
          );
        }
      }

      finally {
        db.close();
      }
    });
  });
}
