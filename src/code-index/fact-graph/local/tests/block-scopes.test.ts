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

function assertTargets(
  facts: readonly Fact[],
  file: string,
  role: Fact["role"],
  name: string,
  targets: readonly (readonly [number, number | undefined])[],
): void {
  for (const [line, declarationLine] of targets) {
    const reference = factAt(
      facts,
      role,
      name,
      line,
    );

    const declaration =
      declarationLine == null
        ? undefined
        : factAt(
            facts,
            "decl",
            name,
            declarationLine,
          );

    assert.deepEqual(
      reference.origin,
      declaration ? { file, symbol: declaration.symbol } : undefined,
      `${role} ${name} at line ${line}`,
    );
  }
}

for (const extension of ["js", "ts"]) {
  for (const deferTypes of [true, false]) {
    it(`restores outer bindings after blocks and preserves block captures (${extension}, deferTypes=${deferTypes})`, () => {
      const file = `entry.${extension}`;

      const source = `const value = "file";
export function inspect(value) {
  const before = value;
  if (true) {
    const value = "if";
    const inside = value;
    const capture = () => value;
  }
  const after = value;
  {
    const value = "sibling";
    const sibling = value;
  }
  return value;
}
const outside = value;
function unrelated() {
  const value = "other";
  return value;
}`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        assertTargets(
          facts,
          file,
          "ref",
          "value",
          [
            [3, 2],
            [6, 5],
            [7, 5],
            [9, 2],
            [12, 11],
            [14, 2],
            [16, 1],
            [19, 18],
          ],
        );
      });
    });

    it(`does not resolve names outside their block or sibling function (${extension}, deferTypes=${deferTypes})`, () => {
      const file = `entry.${extension}`;

      const source = `export function first() {
  const privateValue = 1;
  return privateValue;
}
export function second() {
  return privateValue;
}
{
  const blocked = 1;
}
blocked;`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        assertTargets(
          facts,
          file,
          "ref",
          "privateValue",
          [
            [3, 2],
            [6, undefined],
          ],
        );

        assertTargets(
          facts,
          file,
          "ref",
          "blocked",
          [[11, undefined]],
        );
      });
    });

    it(`resolves hoisted calls in their enclosing block and restores outer calls (${extension}, deferTypes=${deferTypes})`, () => {
      const file = `entry.${extension}`;

      const source = `function leaf() { return "file"; }
export function inspect() {
  leaf();
  {
    leaf();
    function leaf() { return "block"; }
    leaf();
  }
  leaf();
  {
    const leaf = () => "assigned";
    leaf();
  }
  leaf();
}
function unrelated() {
  function leaf() { return "other"; }
  return leaf();
}`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        assertTargets(
          facts,
          file,
          "call",
          "leaf",
          [
            [3, 1],
            [5, 6],
            [7, 6],
            [9, 1],
            [12, 11],
            [14, 1],
            [18, 17],
          ],
        );
      });
    });

    it(`keeps var function scoped and body bindings out of default parameters (${extension}, deferTypes=${deferTypes})`, () => {
      const file = `entry.${extension}`;

      const source = `const token = "file";
export function inspect(first = token) {
  const token = "body";
  const before = hoisted;
  {
    var hoisted = 1;
  }
  const after = hoisted;
  return () => [token, hoisted];
}`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        assertTargets(
          facts,
          file,
          "ref",
          "token",
          [
            [2, 1],
            [9, 3],
          ],
        );

        assertTargets(
          facts,
          file,
          "ref",
          "hoisted",
          [
            [4, 6],
            [8, 6],
            [9, 6],
          ],
        );
      });
    });

    it(`keeps classic for bindings in their loop including conditions and captures (${extension}, deferTypes=${deferTypes})`, () => {
      const file = `entry.${extension}`;

      const source = `const index = "outer";
export function inspect() {
  const before = index;
  for (let index = 0; index < 2; index++) {
    const capture = () => index;
  }
  const after = index;
  for (let index = 0; index < 1; index++) {
    const second = index;
  }
  return index;
}`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        const references = facts.filter(
          (fact) => fact.role === "ref" && fact.name === "index",
        );

        const expected = [1, 4, 4, 4, 1, 8, 8, 8, 1].map((line) => ({
          file,
          symbol: factAt(
            facts,
            "decl",
            "index",
            line,
          ).symbol,
        }));

        assert.deepEqual(
          references.map((fact) => fact.origin),
          expected,
        );
      });
    });

    it(`shares switch bindings across cases and restores the outer binding (${extension}, deferTypes=${deferTypes})`, () => {
      const file = `entry.${extension}`;

      const source = `const token = "outer";
export function inspect() {
  switch (token) {
    case "first":
      let token = "inner";
      const first = token;
      break;
    default:
      const second = token;
  }
  return token;
}`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        assertTargets(
          facts,
          file,
          "ref",
          "token",
          [
            [3, 1],
            [6, 5],
            [9, 5],
            [11, 1],
          ],
        );
      });
    });
  }
}

for (const deferTypes of [true, false]) {
  it(`restores type aliases after their block (deferTypes=${deferTypes})`, () => {
    const file = "entry.ts";

    const source = `type Value = string;
export function inspect() {
  let first: Value;
  {
    type Value = number;
    let inside: Value;
  }
  let after: Value;
}
function unrelated() {
  type Value = boolean;
  let other: Value;
}`;

    withFixture({ [file]: source }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

      assertTargets(
        facts,
        file,
        "type",
        "Value",
        [
          [3, 1],
          [6, 5],
          [8, 1],
          [12, 11],
        ],
      );
    });
  });
}
