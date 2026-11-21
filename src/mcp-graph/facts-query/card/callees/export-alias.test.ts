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
import { mapsOf, sqlIndex } from "../callers/sql-fixture.ts";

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
          { root, at: "callees-export-alias" },
        );

        const sql = sqlIndex(db, root);
        graph.meta.version = sql.meta.version;

        for (const source of [graph, sql]) {
          const direct = await collectDelivery(
            source,
            "callees",
            { queries: [{ file: host, symbol: "host" }] },
          );

          const args = { queries: [{ file: barrel, symbol: "publicHost" }] };

          const aliased = await collectDelivery(
            source,
            "callees",
            args,
          );

          assert.match(direct, /callers=1 testCall=0/);
          assert.match(direct, /calls=2/);

          assert.equal(aliased, direct);

          setCardLimits(source, { CALLEES_LIST: 1 });

          const first = await collectDelivery(
            source,
            "callees",
            args,
          );

          assert.match(first, /selection\b 0\+1\/2 partial/m);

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

          assert.match(rest, /callers=1 testCall=0/);
          assert.doesNotMatch(rest, /^selection\b/m);
          assert.match(rest, /call second\s+\(after\)/);

          assert.doesNotMatch(
            sourceRows(rest).join("\n"),
            /^9  function host/m,
          );
        }
      }

      finally {
        db.close();
      }
    });
  });
}
