import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import type { Fact } from "../../model/types.ts";

function assertBindings(
  facts: readonly Fact[],
  file: string,
  name: string,
  expected: readonly (readonly [number, number])[],
): void {
  const references = facts.filter(
    (fact) =>
      fact.role === "ref" &&
      fact.name === name &&
      fact.referenceKind !== "property-key",
  );

  assert.deepEqual(
    references.map((fact) => fact.line),
    expected.map(([line]) => line),
    `reference positions of ${name}`,
  );

  for (const [index, [line, declarationLine]] of expected.entries()) {
    const declarations = facts.filter(
      (fact) =>
        fact.role === "decl" &&
        fact.name === name &&
        fact.line === declarationLine,
    );

    assert.equal(
      declarations.length,
      1,
      `declaration ${name} at line ${declarationLine}`,
    );

    assert.deepEqual(
      references[index]?.origin,
      { file, symbol: declarations[0]!.symbol },
      `${name} at line ${line}`,
    );
  }
}

for (const extension of ["js", "ts"]) {
  for (const deferTypes of [true, false]) {
    it(`indexes for-of, for-in and for-await bindings in their own scopes (${extension}, deferTypes=${deferTypes})`, () => {
      const file = `entry.${extension}`;

      const source = `const value = "outer";
export async function inspect(items) {
  for (const value of items) {
    const capture = () => value;
    consume(value);
  }
  consume(value);
  for (let value in items) {
    consume(value);
  }
  consume(value);
  for await (const value of items) {
    consume(value);
  }
  consume(value);
}`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        assertBindings(
          facts,
          file,
          "value",
          [
            [4, 3],
            [5, 3],
            [7, 1],
            [9, 8],
            [11, 1],
            [13, 12],
            [15, 1],
          ],
        );

        assert.equal(
          facts.filter((fact) => fact.role === "decl" && fact.name === "value")
            .length,
          4,
        );
      });
    });

    it(`indexes catch bindings and restores outer names after catch (${extension}, deferTypes=${deferTypes})`, () => {
      const file = `entry.${extension}`;

      const source = `const error = "outer";
export function inspect() {
  try { throw 1; }
  catch (error) {
    const capture = () => error;
    consume(error);
  }
  consume(error);
  try { throw 2; }
  catch {
    consume(error);
  }
}`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        assertBindings(
          facts,
          file,
          "error",
          [
            [5, 4],
            [6, 4],
            [8, 1],
            [11, 1],
          ],
        );

        assert.equal(
          facts.filter((fact) => fact.role === "decl" && fact.name === "error")
            .length,
          2,
        );
      });
    });

    it(`indexes nested loop destructuring without turning defaults or computed keys into bindings (${extension}, deferTypes=${deferTypes})`, () => {
      const file = `entry.${extension}`;

      const source = `const fallback = 1;
const key = "value";
const entries = [];
export function inspect() {
  for (const {
    nested: { item: renamed = fallback },
    [key]: picked,
    ...remaining
  } of entries) {
    consume(renamed, picked, remaining);
  }
  for (let [head = fallback, ...tail] of entries) {
    consume(head, tail);
  }
}`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        for (const [name, line, declarationLine] of [
          ["renamed", 10, 6],
          ["picked", 10, 7],
          ["remaining", 10, 8],
          ["head", 13, 12],
          ["tail", 13, 12],
          ["key", 7, 2],
        ] as const)
          assertBindings(
            facts,
            file,
            name,
            [[line, declarationLine]],
          );

        assertBindings(
          facts,
          file,
          "fallback",
          [
            [6, 1],
            [12, 1],
          ],
        );

        assertBindings(
          facts,
          file,
          "entries",
          [
            [9, 3],
            [12, 3],
          ],
        );

        assert.deepEqual(
          facts.filter((fact) => fact.role === "decl").map((fact) => fact.name),
          [
            "fallback",
            "key",
            "entries",
            "inspect",
            "renamed",
            "picked",
            "remaining",
            "head",
            "tail",
          ],
        );
      });
    });

    it(`indexes nested catch destructuring and preserves its default and key references (${extension}, deferTypes=${deferTypes})`, () => {
      const file = `entry.${extension}`;

      const source = `const fallback = 1;
const key = "code";
export function inspect() {
  try { throw {}; }
  catch ({
    details: { message: renamed = fallback },
    [key]: code,
    ...remaining
  }) {
    consume(renamed, code, remaining);
    const capture = () => renamed;
  }
  try { throw []; }
  catch ([first = fallback, ...rest]) {
    consume(first, rest);
  }
}`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        assertBindings(
          facts,
          file,
          "renamed",
          [
            [10, 6],
            [11, 6],
          ],
        );

        for (const [name, line, declarationLine] of [
          ["code", 10, 7],
          ["remaining", 10, 8],
          ["first", 15, 14],
          ["rest", 15, 14],
          ["key", 7, 2],
        ] as const)
          assertBindings(
            facts,
            file,
            name,
            [[line, declarationLine]],
          );

        assertBindings(
          facts,
          file,
          "fallback",
          [
            [6, 1],
            [14, 1],
          ],
        );

        assert.deepEqual(
          facts.filter((fact) => fact.role === "decl").map((fact) => fact.name),
          [
            "fallback",
            "key",
            "inspect",
            "renamed",
            "code",
            "remaining",
            "capture",
            "first",
            "rest",
          ],
        );
      });
    });

    it(`hoists var loop bindings and keeps assignment loops free of declarations (${extension}, deferTypes=${deferTypes})`, () => {
      const file = `entry.${extension}`;

      const source = `const item = "outer";
const items = [];
export function inspect() {
  consume(entry);
  for (var entry of items) {
    consume(entry);
    const capture = () => entry;
  }
  consume(entry);
  let assigned;
  for (assigned of items) {
    consume(assigned);
  }
  for ({ item: assigned } of items) {
    consume(assigned);
  }
  for ([assigned] of items) {
    consume(assigned);
  }
  for (assigned in items) {
    consume(assigned);
  }
  consume(item);
}`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        assertBindings(
          facts,
          file,
          "entry",
          [
            [4, 5],
            [6, 5],
            [7, 5],
            [9, 5],
          ],
        );

        assertBindings(
          facts,
          file,
          "assigned",
          [
            [11, 10],
            [12, 10],
            [14, 10],
            [15, 10],
            [17, 10],
            [18, 10],
            [20, 10],
            [21, 10],
          ],
        );

        assertBindings(
          facts,
          file,
          "item",
          [[23, 1]],
        );

        assert.deepEqual(
          facts.filter((fact) => fact.role === "decl").map((fact) => fact.name),
          ["item", "items", "inspect", "entry", "capture", "assigned"],
        );
      });
    });
  }
}
