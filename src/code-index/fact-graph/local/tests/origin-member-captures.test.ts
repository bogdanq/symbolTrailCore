/** Захваты в объектных полях одноимённых классов сохраняют точную область конструктора. */
import { it } from "node:test";
import assert from "node:assert/strict";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  it(`keeps implicit-object callbacks in their exact same-name constructor scope (${extension})`, () => {
    const file = `captures.${extension}`;

    const block = (value: number) => `{
  class Box {
    constructor() {
      const local = ${value};
      const helper = () => local;
      this.param = { fff: () => local + helper() };
    }
  }
  new Box();
}`;

    withFixture({ [file]: `${block(12)}\n${block(24)}` }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)[file]!.facts;

      const classes = facts.filter((fact) => fact.declKind === "class");

      assert.equal(classes.length, 2);

      for (const owner of classes) {
        const constructor = facts.find(
          (fact) =>
            fact.declKind === "method" &&
            fact.name === "constructor" &&
            fact.parent === owner.symbol,
        );

        const parameter = facts.find(
          (fact) => fact.name === "param" && fact.parent === owner.symbol,
        );

        assert.ok(constructor);
        assert.ok(parameter);
        assert.equal(parameter.parent, owner.symbol);

        const callback = facts.find(
          (fact) => fact.name === "fff" && fact.parent === parameter.symbol,
        );

        const local = facts.find(
          (fact) => fact.name === "local" && fact.parent === constructor.symbol,
        );

        const helper = facts.find(
          (fact) =>
            fact.declKind === "function" &&
            fact.name === "helper" &&
            fact.parent === constructor.symbol,
        );

        assert.ok(callback);
        assert.ok(local);
        assert.ok(helper);
        assert.equal(callback.parent, parameter.symbol);

        const reference = facts.find(
          (fact) =>
            fact.role === "ref" &&
            fact.name === "local" &&
            fact.parent === callback.symbol,
        );

        const call = facts.find(
          (fact) =>
            fact.role === "call" &&
            fact.name === "helper" &&
            fact.parent === callback.symbol,
        );

        assert.ok(reference);
        assert.ok(call);
        assert.deepEqual(reference.origin, { file, symbol: local.symbol });
        assert.deepEqual(call.origin, { file, symbol: helper.symbol });
      }
    });
  });
}
