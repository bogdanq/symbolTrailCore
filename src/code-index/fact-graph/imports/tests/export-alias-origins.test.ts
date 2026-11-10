import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  it(`resolves a renamed export to its local source despite a same-name import (${extension})`, () => {
    const source = `import {one, two} from "./provider";
export {one as two};
one();
two();`;

    withFixture(
      {
        [`provider.${extension}`]:
          "export function one() {} export function two() {}",
        [`facade.${extension}`]: source,
        [`consumer.${extension}`]: 'import {two} from "./facade"; two();',
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);
        const provider = facts[`provider.${extension}`]!.facts;

        const first = provider.find(
          (fact) => fact.role === "decl" && fact.name === "one",
        );

        const second = provider.find(
          (fact) => fact.role === "decl" && fact.name === "two",
        );

        assert.ok(first?.symbol);
        assert.ok(second?.symbol);
        const facade = facts[`facade.${extension}`]!.facts;

        const renamed = facade.find(
          (fact) =>
            fact.role === "ref" &&
            fact.name_start === source.indexOf("as two") + 3,
        );

        assert.deepEqual(renamed?.origin, {
          file: `provider.${extension}`,
          symbol: first.symbol,
        });

        const ordinary = facade.find(
          (fact) => fact.role === "call" && fact.name === "two",
        );

        assert.deepEqual(ordinary?.origin, {
          file: `provider.${extension}`,
          symbol: second.symbol,
        });

        const imported = facts[`consumer.${extension}`]!.facts.find(
          (fact) => fact.role === "call" && fact.name === "two",
        );

        assert.deepEqual(imported?.origin, {
          file: `provider.${extension}`,
          symbol: first.symbol,
        });
      },
    );
  });
}
