import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import type { Fact } from "../../model/types.ts";

function assertTypeTargets(
  facts: readonly Fact[],
  name: string,
  expected: readonly (readonly [number, number | undefined])[],
): void {
  const references = facts.filter(
    (fact) => fact.role === "type" && fact.name === name,
  );

  for (const [line, declarationLine] of expected) {
    const reference = references.find((fact) => fact.line === line);

    assert.ok(reference);

    const declaration = facts.find(
      (fact) =>
        fact.role === "decl" &&
        fact.name === name &&
        fact.line === declarationLine,
    );

    if (declarationLine != null) assert.ok(declaration);

    assert.deepEqual(
      reference.origin,
      declaration
        ? { file: "entry.ts", symbol: declaration.symbol }
        : undefined,
      `${name} at line ${line}`,
    );
  }

  assert.deepEqual(
    references.map((fact) => fact.line),
    expected.map(([line]) => line),
  );
}

for (const deferTypes of [true, false]) {
  it(`limits mapped type bindings to remapping and result positions (deferTypes=${deferTypes})`, () => {
    const source = `type Key = "outer";
type Mapped = {
  [Key in
    Key
    as Key
  ]: Key;
};
type After = Key;`;

    withFixture({ "entry.ts": source }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap, { deferTypes })["entry.ts"]!.facts;

      assertTypeTargets(
        facts,
        "Key",
        [
          [4, 1],
          [5, undefined],
          [6, undefined],
          [8, 1],
        ],
      );

      assert.equal(
        facts.filter((fact) => fact.role === "decl" && fact.name === "Key")
          .length,
        1,
      );
    });
  });

  it(`limits infer bindings to the conditional true branch (deferTypes=${deferTypes})`, () => {
    const source = `type Item = "outer";
type Choice<T> = T extends { value: infer Item }
  ? Item
  : Item;
type After = Item;`;

    withFixture({ "entry.ts": source }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap, { deferTypes })["entry.ts"]!.facts;

      assertTypeTargets(
        facts,
        "Item",
        [
          [3, undefined],
          [4, 1],
          [5, 1],
        ],
      );

      assert.equal(
        facts.filter((fact) => fact.role === "decl" && fact.name === "Item")
          .length,
        1,
      );
    });
  });
}
