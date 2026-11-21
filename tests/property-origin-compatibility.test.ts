import assert from "node:assert/strict";
import { it } from "node:test";
import { Checker, type Symbol } from "../src/code-index/ts-runtime/sync.ts";
import { withFixture } from "../src/test/pipeline.ts";
import { buildFileGraph } from "../src/code-index/file-graph/index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import {
  buildFactsMap,
  type Fact,
} from "../src/code-index/fact-graph/index.ts";
import { graphFromMaps } from "../src/mcp-graph/load.ts";
import { graphQuery } from "../src/mcp-graph/facts-query/graph/index.ts";

function withGraph(
  extension: string,
  code: string,
  run: (
    file: string,
    facts: Fact[],
    graph: ReturnType<typeof graphFromMaps>,
  ) => void,
): void {
  const file = `entry.${extension}`;

  withFixture({ [file]: code }, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap);

    const graph = graphFromMaps(
      fileMap,
      factsMap,
      { root },
    );

    run(
      file,
      factsMap[file]!.facts,
      graph,
    );
  });
}

function declaration(facts: Fact[], name: string): Fact {
  const found = facts.find(
    (fact) => fact.role === "decl" && fact.name === name,
  );

  assert.ok(found, `missing declaration ${name}`);

  return found;
}

for (const extension of ["js", "ts"]) {
  it(`preserves returned property-access callback targets (${extension})`, () => {
    withGraph(
      extension,
      `const service = { work: () => "готово" };
function make() { return { run: service.work }; }
make().run();`,
      (file, facts, graph) => {
        const work = declaration(facts, "work");

        const call = facts.find(
          (fact) => fact.role === "call" && fact.name === "run",
        );

        const read = facts.find(
          (fact) =>
            fact.role === "ref" &&
            fact.name === "work" &&
            fact.referenceKind == null,
        );

        const key = facts.find(
          (fact) =>
            fact.name === "work" && fact.referenceKind === "property-key",
        );

        assert.ok(key);
        assert.equal(key.origin, undefined);
        assert.equal(key.lib, undefined);
        assert.deepEqual(call?.origin, { file, symbol: work.symbol });
        assert.deepEqual(read?.origin, { file, symbol: work.symbol });

        const depends = graphQuery(graph, {
          file,
          symbol: "make",
          view: "depends",
          limit: 100,
        });

        assert.ok(
          depends.sites.some(
            (site) =>
              site.role === "ref" && site.origin?.symbol === work.symbol,
          ),
        );
      },
    );
  });

  it(`preserves shorthand and identifier alias reads and calls (${extension})`, () => {
    withGraph(
      extension,
      `function work() {}
const alias = work;
const grouped = { work };
const direct = { run: alias };
export function invoke() {
  grouped.work();
  direct.run();
  void grouped.work;
  void direct.run;
}`,
      (file, facts, graph) => {
        const work = declaration(facts, "work");

        const sites = facts.filter(
          (fact) =>
            fact.inFunction === "invoke" &&
            (fact.object === "grouped" || fact.object === "direct") &&
            (fact.role === "call" || fact.role === "ref"),
        );

        assert.equal(sites.length, 4);

        for (const site of sites) {
          assert.deepEqual(site.origin, { file, symbol: work.symbol });
        }

        const depends = graphQuery(graph, {
          file,
          symbol: "invoke",
          view: "depends",
          limit: 100,
        });

        assert.equal(
          depends.sites.filter((site) => site.origin?.symbol === work.symbol)
            .length,
          4,
        );
      },
    );
  });

  it(`retains callback initializer references in the factory scope (${extension})`, () => {
    withGraph(
      extension,
      `const f2 = () => {};
const f = () => { return { run: f2 }; };
f().run();`,
      (file, facts, graph) => {
        const callback = declaration(facts, "f2");

        const call = facts.find(
          (fact) => fact.role === "call" && fact.name === "run",
        );

        assert.deepEqual(call?.origin, { file, symbol: callback.symbol });

        const depends = graphQuery(graph, {
          file,
          symbol: "f",
          view: "depends",
          limit: 100,
        });

        assert.ok(
          depends.sites.some(
            (site) =>
              site.role === "ref" && site.origin?.symbol === callback.symbol,
          ),
        );
      },
    );
  });

  it(`retains constructor-style assignments in their method scope (${extension})`, () => {
    withGraph(
      extension,
      `function work() {}
class A {
  init() { this.x = work(); }
}`,
      (file, facts, graph) => {
        const work = declaration(facts, "work");

        const depends = graphQuery(graph, {
          file,
          symbol: "init",
          view: "depends",
          filter: "calls",
          limit: 100,
        });

        assert.deepEqual(
          depends.sites.map((site) => ({
            name: site.name,
            origin: site.origin,
          })),
          [{ name: "work", origin: { file, symbol: work.symbol } }],
        );
      },
    );
  });

  it(`avoids semantic queries for unrelated writes while resolving properties (${extension})`, (t) => {
    const original: (
      this: Checker,
      file: string,
      position: number,
    ) => Symbol | undefined = Checker.prototype.getSymbolAtPosition;

    let positions = 0;

    t.mock.method(
      Checker.prototype,
      "getSymbolAtPosition",
      function (this: Checker, file: string, query: number | number[]) {
        positions += Array.isArray(query) ? query.length : 1;

        return original.call(
          this,
          file,
          query as number,
        );
      } as Checker["getSymbolAtPosition"],
    );

    const examples = [
      "function task() {} const obj = { run: task }; obj.run();",
      "const obj = { value: 1 }; void obj.value;",
      "function task() {} function make() { return { run: task }; } make().run();",
    ];

    for (const code of examples) {
      positions = 0;

      withGraph(
        extension,
        code,
        () => {},
      );

      const expected = positions;
      positions = 0;

      withGraph(
        extension,
        `${code}\nlet unrelated = 0; unrelated = 1;`,
        () => {},
      );

      assert.equal(
        positions,
        expected,
        `unrelated writes added semantic symbol queries: ${code}`,
      );
    }
  });
}
