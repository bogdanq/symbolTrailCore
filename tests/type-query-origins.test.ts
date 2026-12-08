import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../src/code-index/file-graph/index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import { buildFactsMap } from "../src/code-index/fact-graph/index.ts";
import {
  openIndex,
  openIndexRead,
  readFactsMap,
  sqlUnusedDecls,
  writeRepo,
} from "../src/sqlite/store.ts";
import { graphFromMaps } from "../src/mcp-graph/load.ts";
import { deadCard } from "../src/mcp-graph/facts-query/card/index.ts";
import {
  mapsOf,
  sqlIndex,
} from "../src/mcp-graph/facts-query/card/context/sql-fixture.ts";
import { withFixture } from "../src/test/pipeline.ts";

for (const extension of ["js", "ts"]) {
  it(`preserves named and namespace type-query uses in dead and SQLite (${extension})`, () => {
    const provider = `provider.${extension}`;

    const code = `import type { factory as make, Token, unused } from "./provider";
import type * as api from "./provider";
export type Named = ReturnType<typeof make<Token>>;
export type Qualified = ReturnType<typeof api.factory<Token>>;
export type Plain = ReturnType<typeof api.factory>;
`;

    const factory =
      extension === "ts"
        ? "export function factory<T>(value: T) { return value; }"
        : "/** @template T @param {T} value @returns {T} */\nexport function factory(value) { return value; }";

    withFixture(
      {
        [provider]: `${factory}\nexport class Token {}\nexport class unused {}\n`,
        "consumer.ts": code,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const factsMap = buildFactsMap(fileMap);
        const facts = factsMap["consumer.ts"]!.facts;

        for (const name of ["make", "api", "Token"]) {
          const declaration = facts.find(
            (fact) => fact.role === "decl" && fact.name === name,
          );

          const references = facts.filter(
            (fact) => fact.role === "type" && fact.name === name,
          );

          assert.ok(declaration);

          assert.equal(
            references.length,
            name === "make" ? 1 : 2,
            name,
          );

          for (const reference of references) {
            assert.deepEqual(reference.binding, {
              file: "consumer.ts",
              symbol: declaration.symbol,
            });
          }
        }

        const target = factsMap[provider]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "factory",
        );

        assert.ok(target);

        for (const reference of facts.filter(
          (fact) =>
            fact.role === "type" &&
            (fact.name === "make" || fact.name === "factory"),
        )) {
          assert.deepEqual(reference.origin, {
            file: provider,
            symbol: target.symbol,
          });
        }

        const graph = graphFromMaps(
          fileMap,
          factsMap,
          { root },
        );

        const database = path.join(root, "index.sqlite");
        let db = openIndex(database);

        try {
          writeRepo(
            db,
            "app",
            mapsOf(graph),
            { root, at: "type-query-origins" },
          );

          db.close();
          db = openIndexRead(database);
          assert.deepEqual(readFactsMap(db, "app"), factsMap);

          const unused = sqlUnusedDecls(
            db,
            "app",
            ["consumer.ts"],
            false,
          );

          assert.deepEqual(
            unused.hits.filter((hit) => hit.line <= 2).map((hit) => hit.name),
            ["unused"],
          );

          for (const source of [graph, sqlIndex(db, root)]) {
            const text = deadCard(source, { src: "consumer.ts" });

            assert.match(text, /kinds file=1 export=3 import=1 decl=3/);
            assert.match(text, /unused unused-binding/);
            assert.doesNotMatch(text, /\b(make|api|Token) unused-binding\b/);
          }
        }

        finally {
          db.close();
        }
      },
    );
  });
}

it("resolves typeof targets as values and their generic arguments as types", () => {
  const code = `type factory = { wrong: string };
function factory<T>(value: T) { return value; }
type Token = { tag: "type" };
const Token = 1;
type ns = { wrong: string };
const ns = { factory };
export type Named = typeof factory<Token>;
export type Qualified = typeof ns.factory<Token>;
`;

  withFixture({ "entry.ts": code }, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const facts = buildFactsMap(fileMap)["entry.ts"]!.facts;

    for (const [marker, name, kind] of [
      ["typeof factory<Token>", "factory", "function"],
      ["typeof ns.factory<Token>", "ns", "variable"],
      ["factory<Token>", "Token", "type"],
    ] as const) {
      const target = facts.find(
        (fact) =>
          fact.role === "decl" && fact.name === name && fact.declKind === kind,
      );

      const start = code.indexOf(name, code.indexOf(marker));

      const reference = facts.find(
        (fact) => fact.role === "type" && fact.name_start === start,
      );

      assert.ok(target);
      assert.ok(reference);

      assert.deepEqual(reference.origin, {
        file: "entry.ts",
        symbol: target.symbol,
      });
    }
  });
});
