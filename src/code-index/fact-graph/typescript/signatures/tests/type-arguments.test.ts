/** Type-аргументы вызовов проходят тот же пайплайн origin, что аннотации. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline";
import { buildFileGraph } from "../../../../file-graph/build";
import { createJavascriptPack } from "../../../../lang/index";
import { buildFactsMap } from "../../../builder/build";

for (const extension of ["js", "ts", "jsx", "tsx"]) {
  it(`keeps constructors, calls and their type arguments distinct (${extension})`, () => {
    const typed = extension === "ts" || extension === "tsx";
    const args = typed ? "<T>" : "";
    const file = `use.${extension}`;

    withFixture(
      {
        "model.ts": "export type T = { value: number };\n",
        [file]: `${typed ? 'import type { T } from "./model.ts";\n' : ""}function run() {
  new Factory${args}();
  create${args}();
  receiver.method${args}();
}`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const factsMap = buildFactsMap(fileMap);
        const facts = factsMap[file]!.facts;

        const calls = facts.filter((fact) => fact.role === "call");

        const types = facts.filter(
          (fact) => fact.role === "type" && fact.name === "T",
        );

        const target = factsMap["model.ts"]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "T",
        );

        assert.deepEqual(
          calls.map((fact) => fact.name),
          ["Factory", "create", "method"],
        );

        assert.equal(calls[0]!.isNew, true);
        assert.equal(types.length, typed ? 3 : 0);

        for (const type of types) {
          assert.deepEqual(type.origin, {
            file: "model.ts",
            symbol: target!.symbol,
          });

          assert.equal(type.parent, calls[0]!.parent);
        }
      },
    );
  });
}
