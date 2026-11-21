import assert from "node:assert/strict";
import { it } from "node:test";
import { Checker } from "../../../ts-runtime/sync.ts";
import {
  isCallExpression,
  isPropertyAccessExpression,
  type Node,
} from "../../../ts-runtime/ast.ts";
import { libCards } from "../cards.ts";
import { withLibraryFacts, fileFacts } from "./library-targets-fixture.ts";

for (const extension of ["js", "ts"]) {
  it(`skips standard signatures and preserves merged external overloads (${extension})`, (test) => {
    const signature = Checker.prototype.getResolvedSignature;
    let standardQueries = 0;

    test.mock.method(
      Checker.prototype,
      "getResolvedSignature",
      function (this: Checker, node: Node) {
        if (
          isCallExpression(node) &&
          isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === "max"
        )
          standardQueries += 1;

        return signature.call(this, node);
      },
    );

    withLibraryFacts(
      {
        "node_modules/outside/index.d.ts": `export {};
declare global {
  interface Math { min(value: "custom"): "custom"; }
  interface ObjectConstructor { (value: "custom"): "custom"; }
}`,
        [`entry.${extension}`]: `import "outside";
Math.max(1, 2);
Math.max(3, 4);
Math.min("custom");
Object("custom");`,
      },
      (facts) => {
        const cards = libCards(facts);

        const calls = fileFacts(facts, `entry.${extension}`).filter(
          (fact) => fact.role === "call",
        );

        for (const name of ["min", "Object"]) {
          const call = calls.find((fact) => fact.name === name);

          assert.ok(call?.lib);
          const card = call.lib.i === undefined ? undefined : cards[call.lib.i];
          assert.ok(card);
          assert.equal(card.pkg, "typescript");
          assert.match(card.signature ?? "", /value: "custom"/);
        }

        assert.equal(standardQueries, 0);

        for (const call of calls.filter((fact) => fact.name === "max"))
          assert.equal(call.lib, undefined);
      },
    );
  });
}
