import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  it(`resolves CommonJS instance calls to the actual provider method (${extension})`, () => {
    const provider = `class CodePathState {
  pushChainContext() { return 1; }
  makeOptionalNode() { return 2; }
}
${extension === "ts" ? "export = CodePathState;" : "module.exports = CodePathState;"}`;

    const imported =
      extension === "ts"
        ? 'import CodePathState = require("./state");'
        : 'const CodePathState = require("./state");';

    withFixture(
      {
        [`state.${extension}`]: provider,
        [`analyzer.${extension}`]: `${imported}
const state = new CodePathState();
state.pushChainContext();
state.makeOptionalNode();
const unrelated = { pushChainContext() { return 3; } };
unrelated.pushChainContext();
state.absent();`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

        const factsMap = buildFactsMap(fileMap);
        const providerFacts = factsMap[`state.${extension}`]!.facts;
        const consumerFacts = factsMap[`analyzer.${extension}`]!.facts;

        for (const [name, line] of [
          ["pushChainContext", 3],
          ["makeOptionalNode", 4],
        ] as const) {
          const target = providerFacts.find(
            (fact) => fact.role === "decl" && fact.name === name,
          );

          const call = consumerFacts.find(
            (fact) =>
              fact.role === "call" && fact.name === name && fact.line === line,
          );

          assert.ok(target?.symbol);

          assert.deepEqual(call?.origin, {
            file: `state.${extension}`,
            symbol: target.symbol,
          });

          assert.deepEqual(call?.originResolution, {
            source: "typescript",
            target: "declaration",
          });

          assert.notEqual(call?.likely, "any");
        }

        const unrelatedCall = consumerFacts.find(
          (fact) =>
            fact.role === "call" &&
            fact.name === "pushChainContext" &&
            fact.line === 6,
        );

        assert.equal(unrelatedCall?.origin?.file, `analyzer.${extension}`);
        assert.ok(unrelatedCall?.origin?.symbol);

        const unresolved = consumerFacts.find(
          (fact) => fact.role === "call" && fact.name === "absent",
        );

        assert.ok(unresolved);
        assert.equal(unresolved.origin, undefined);
      },
    );
  });
}
