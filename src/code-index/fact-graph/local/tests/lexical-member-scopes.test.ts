/** Владение членом не меняет лексические захваты и исходящие связи тела. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/index.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import type { Fact } from "../../model/types.ts";
import { graphFromMaps } from "../../../../mcp-graph/load.ts";
import { graphQuery } from "../../../../mcp-graph/facts-query/graph/index.ts";

function withFacts(
  extension: string,
  code: string,
  verify: (facts: Fact[], file: string) => void,
): void {
  const file = `entry.${extension}`;

  withFixture({ [file]: code }, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap);

    verify(factsMap[file]!.facts, file);
  });
}

for (const extension of ["js", "ts"]) {
  it(`keeps object members out of lexical bindings and captures (${extension})`, () => {
    withFacts(
      extension,
      `const value = "outer";
function leaf() { return 1; }
export function make(value${extension === "ts" ? ": string" : ""}) {
  const holder = {
    value: "property",
    leaf: () => 2,
    arrow: () => value,
    regular: function () { return value; },
    method() { return leaf(); },
  };
  class Inner { read() { return value; } }
  return { holder, Inner };
}`,
      (facts, file) => {
        const parameter = facts.find(
          (fact) => fact.declKind === "parameter" && fact.name === "value",
        );

        const leaf = facts.find(
          (fact) =>
            fact.role === "decl" && fact.name === "leaf" && fact.line === 2,
        );

        assert.ok(parameter);
        assert.ok(leaf);

        for (const name of ["arrow", "regular", "read"]) {
          const reference = facts.find(
            (fact) =>
              fact.role === "ref" &&
              fact.name === "value" &&
              fact.inFunction === name,
          );

          assert.deepEqual(reference?.origin, {
            file,
            symbol: parameter.symbol,
          });
        }

        const call = facts.find(
          (fact) =>
            fact.role === "call" &&
            fact.name === "leaf" &&
            fact.inFunction === "method",
        );

        assert.deepEqual(call?.origin, { file, symbol: leaf.symbol });
      },
    );
  });

  it(`keeps lexical this through arrows and distinguishes nested class owners (${extension})`, () => {
    withFacts(
      extension,
      `export class Box {
  value = 1;
  read() {
    const first = () => {
      const second = () => this.value;
      return second();
    };
    const holder = { arrow: () => this.value };
    class Box {
      value = 2;
      read() { return this.value; }
    }
    return first() + holder.arrow() + this.value + new Box().read();
  }
  static value = 3;
  static read() { const step = () => this.value; return step(); }
}`,
      (facts, file) => {
        for (const [line, targetLine] of [
          [5, 2],
          [8, 2],
          [11, 10],
          [13, 2],
          [16, 15],
        ]) {
          const target = facts.find(
            (fact) =>
              fact.role === "decl" &&
              fact.name === "value" &&
              fact.line === targetLine,
          );

          const reference = facts.find(
            (fact) =>
              fact.role === "ref" &&
              fact.name === "value" &&
              fact.line === line,
          );

          assert.ok(target);

          assert.deepEqual(reference?.origin, {
            file,
            symbol: target.symbol,
          });
        }
      },
    );
  });

  it(`keeps implicit field initializer calls in their constructor and method (${extension})`, () => {
    const file = `entry.${extension}`;

    withFixture(
      {
        [file]: `function first() { return 1; }
function second() { return 2; }
export class Box {
  constructor() { this.value = first(); this.value = second(); }
  init() { this.other = first(); }
}`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const factsMap = buildFactsMap(fileMap);

        const graph = graphFromMaps(
          fileMap,
          factsMap,
          { root },
        );

        for (const [symbol, names] of [
          ["constructor", ["first", "second"]],
          ["init", ["first"]],
          ["Box", []],
        ] as const) {
          const result = graphQuery(graph, {
            file,
            symbol,
            view: "depends",
            filter: "calls",
          });

          assert.equal(result.error, undefined);

          assert.deepEqual(
            result.sites.map((site) => site.name),
            names,
          );
        }
      },
    );
  });

  it(`keeps a named property expression's self reference out of outer bindings (${extension})`, () => {
    withFacts(
      extension,
      `function internal() { return -1; }
const holder = {
  run: function internal(count${extension === "ts" ? ": number" : ""})${extension === "ts" ? ": number" : ""} {
    return count ? internal(count - 1) : 0;
  },
};
holder.run(1);`,
      (facts, file) => {
        const expression = facts.find(
          (fact) =>
            fact.role === "decl" &&
            fact.name === "run" &&
            fact.declKind === "function",
        );

        const recursive = facts.find(
          (fact) => fact.role === "call" && fact.name === "internal",
        );

        assert.ok(expression);

        assert.deepEqual(recursive?.origin, {
          file,
          symbol: expression.symbol,
        });
      },
    );
  });
}
