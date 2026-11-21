import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import type { Fact } from "../../model/types.ts";

function factAt(
  facts: readonly Fact[],
  role: Fact["role"],
  name: string,
  line: number,
): Fact {
  const matches = facts.filter(
    (fact) => fact.role === role && fact.name === name && fact.line === line,
  );

  assert.equal(
    matches.length,
    1,
    `${role} ${name} at line ${line}`,
  );

  return matches[0]!;
}

for (const extension of ["js", "ts"]) {
  for (const named of [false, true]) {
    it(`restores enclosing parents after same-name nested functions (${extension}, named=${named})`, () => {
      const callback = named ? "function repeat()" : "() =>";
      const name = named ? "repeat" : "anonymous";
      const annotation = extension === "ts" ? ": Value" : "";

      const source = `function wrap(callback) { callback(); }
function target() {}
class Value {}
const value = new Value();
wrap(${callback} {
  wrap(${callback} {
    wrap(${callback} { target(); });
    const afterNested${annotation} = value;
    target();
  });
  const afterOuter${annotation} = value;
  target();
});
wrap(${callback} { target(); });`;

      withFixture({ [`a.${extension}`]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[`a.${extension}`]!.facts;

        const outer = factAt(
          facts,
          "decl",
          name,
          5,
        );

        const middle = factAt(
          facts,
          "decl",
          name,
          6,
        );

        const inner = factAt(
          facts,
          "decl",
          name,
          7,
        );

        const sibling = factAt(
          facts,
          "decl",
          name,
          14,
        );

        assert.equal(
          new Set([outer, middle, inner, sibling].map((fact) => fact.symbol))
            .size,
          4,
        );

        assert.equal(
          factAt(
            facts,
            "call",
            "target",
            9,
          ).parent,
          middle.symbol,
        );

        assert.equal(
          factAt(
            facts,
            "call",
            "target",
            7,
          ).parent,
          inner.symbol,
        );

        assert.equal(
          factAt(
            facts,
            "call",
            "target",
            12,
          ).parent,
          outer.symbol,
        );

        assert.equal(
          factAt(
            facts,
            "call",
            "target",
            14,
          ).parent,
          sibling.symbol,
        );

        assert.equal(outer.parent, undefined);
        assert.equal(middle.parent, outer.symbol);
        assert.equal(inner.parent, middle.symbol);
        assert.equal(sibling.parent, undefined);

        assert.equal(
          factAt(
            facts,
            "decl",
            "afterNested",
            8,
          ).parent,
          middle.symbol,
        );

        assert.equal(
          factAt(
            facts,
            "ref",
            "value",
            8,
          ).parent,
          middle.symbol,
        );

        assert.equal(
          factAt(
            facts,
            "decl",
            "afterOuter",
            11,
          ).parent,
          outer.symbol,
        );

        assert.equal(
          factAt(
            facts,
            "ref",
            "value",
            11,
          ).parent,
          outer.symbol,
        );

        if (extension === "ts") {
          assert.equal(
            factAt(
              facts,
              "type",
              "Value",
              8,
            ).parent,
            middle.symbol,
          );

          assert.equal(
            factAt(
              facts,
              "type",
              "Value",
              11,
            ).parent,
            outer.symbol,
          );
        }
      });
    });
  }
}
