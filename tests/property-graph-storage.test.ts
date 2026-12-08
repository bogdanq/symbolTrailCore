/** Объявления полей сохраняются актуальной схемой и дают одинаковые карты MCP. */
import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../src/code-index/file-graph/index.ts";
import { buildFactsMap } from "../src/code-index/fact-graph/index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import { graphQuery } from "../src/mcp-graph/facts-query/graph/index.ts";
import { contextCard } from "../src/mcp-graph/facts-query/card/index.ts";
import {
  mapsOf,
  sqlIndex,
} from "../src/mcp-graph/facts-query/card/context/sql-fixture.ts";
import { graphFromMaps } from "../src/mcp-graph/load.ts";
import {
  openIndex,
  readFactsMap,
  readSchemaVersion,
  writeRepo,
} from "../src/sqlite/store.ts";
import { withFixture } from "../src/test/pipeline.ts";

for (const extension of ["js", "ts"]) {
  it(`preserves property origins, owners and execution scopes through SQLite (${extension})`, () => {
    const file = `entry.${extension}`;

    const code = `function work() { return 1; }
const service = { work };
function make() { return { run: service.work }; }
class A {
  init() { this.x = work(); }
}
make().run();
`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap[file]!.facts;

      const graph = graphFromMaps(
        fileMap,
        factsMap,
        { root },
      );

      const db = openIndex(path.join(root, "index.sqlite"));

      try {
        writeRepo(
          db,
          "app",
          mapsOf(graph),
          { root, at: "properties" },
        );

        const stored = readFactsMap(db, "app")[file]!.facts;

        assert.deepEqual(stored, facts);
        assert.equal(readSchemaVersion(db), 26);

        const declarations = stored.filter((fact) => fact.role === "decl");

        const work = declarations.find(
          (fact) => fact.name === "work" && fact.declKind === "function",
        );

        const make = declarations.find((fact) => fact.name === "make");

        const owner = declarations.find((fact) => fact.name === "A");

        const init = declarations.find((fact) => fact.name === "init");

        const field = declarations.find((fact) => fact.name === "x");

        const container = declarations.find(
          (fact) => fact.declKind === "object",
        );

        const property = declarations.find((fact) => fact.name === "run");

        assert.ok(work);
        assert.ok(make);
        assert.ok(owner);
        assert.ok(init);
        assert.ok(field);
        assert.ok(container);
        assert.ok(property);
        assert.equal(container.parent, make.symbol);
        assert.equal(property.parent, container.symbol);
        assert.equal(field.parent, owner.symbol);
        assert.equal(field.object, "this");

        const call = stored.find(
          (fact) => fact.role === "call" && fact.name === "work",
        );

        const returnedCall = stored.find(
          (fact) => fact.role === "call" && fact.name === "run",
        );

        assert.equal(call?.parent, init.symbol);
        assert.deepEqual(call?.origin, { file, symbol: work.symbol });
        assert.deepEqual(returnedCall?.origin, { file, symbol: work.symbol });

        const index = sqlIndex(db, root);
        graph.meta.version = index.meta.version;

        for (const symbol of ["make", "init"]) {
          const query = { file, symbol, view: "depends" as const };
          const expected = graphQuery(graph, query);
          const actual = graphQuery(index, query);

          assert.equal(expected.error, undefined);
          assert.ok(expected.sites.length > 0);
          assert.deepEqual(actual, expected);

          assert.equal(
            contextCard(index, { direction: "outgoing", file, symbol }),
            contextCard(graph, { direction: "outgoing", file, symbol }),
          );
        }

        const callers = { file, symbol: "work" };

        assert.equal(
          contextCard(index, { ...callers, direction: "incoming" }),
          contextCard(graph, { ...callers, direction: "incoming" }),
        );

        const incoming = graphQuery(index, {
          file,
          symbol: "work",
          filter: "calls",
        });

        assert.equal(incoming.error, undefined);

        assert.deepEqual(
          incoming.sites.map((site) => [site.name, site.parent]),
          [
            ["work", init.symbol],
            ["run", undefined],
          ],
        );
      }

      finally {
        db.close();
      }
    });
  });
}
