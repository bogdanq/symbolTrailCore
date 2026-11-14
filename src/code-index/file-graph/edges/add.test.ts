import assert from "node:assert/strict";
import { it } from "node:test";
import { addImport, createImportedByEdges } from "../index.ts";
import type { Node } from "../types.ts";
import { addIncomingEdge, addOutgoingEdge } from "./add.ts";
import { EdgeIndexes } from "./indexes.ts";
import type { EdgeInput } from "./model.ts";

function nodeOf(): Node {
  return { id: "entry.js", absPath: "/entry.js", in: [], out: [], exports: {} };
}

for (const indexed of [false, true]) {
  it(`merges specifiers and their earliest lines in both directions (indexed=${indexed})`, () => {
    const node = nodeOf();
    const indexes = indexed ? new EdgeIndexes() : undefined;

    const inputs: EdgeInput[] = [
      { file: "leaf.js", kind: "import", specifiers: ["later"], line: 8 },
      { file: "leaf.js", kind: "import", specifiers: ["early"], line: 2 },
      { file: "leaf.js", kind: "import", specifiers: ["later"], line: 4 },
    ];

    for (const input of inputs) {
      addOutgoingEdge(
        node,
        input,
        indexes,
      );

      addIncomingEdge(
        node,
        input,
        indexes,
      );
    }

    const details = {
      kind: "import",
      specifiers: ["later", "early"],
      line: 2,
      nameLine: { later: 4 },
    };

    assert.deepEqual(node.out, [{ to: "leaf.js", ...details }]);
    assert.deepEqual(node.in, [{ from: "leaf.js", ...details }]);
  });

  it(`keeps side-effect sites apart by column and repository (indexed=${indexed})`, () => {
    const node = nodeOf();
    const indexes = indexed ? new EdgeIndexes() : undefined;

    const input: EdgeInput = {
      file: "setup.js",
      kind: "import",
      specifiers: ["*"],
      sideEffect: true,
      line: 1,
      importRange: { line: 1, column: 1, endLine: 1, endColumn: 20 },
    };

    for (const edge of [
      input,
      input,
      {
        ...input,
        importRange: {
          ...input.importRange,
          line: 1,
          column: 21,
          endLine: 1,
          endColumn: 40,
        },
      },
      { ...input, repo: "other" },
    ]) {
      addOutgoingEdge(
        node,
        edge,
        indexes,
      );

      addIncomingEdge(
        node,
        edge,
        indexes,
      );
    }

    assert.equal(node.out.length, 3);
    assert.equal(node.in.length, 3);

    assert.deepEqual(
      node.out.map((edge) => edge.repo),
      [undefined, undefined, "other"],
    );
  });

  it(`merges existing graph arrays and prototype-like names (indexed=${indexed})`, () => {
    const node = nodeOf();

    const input: EdgeInput = {
      file: "leaf.js",
      kind: "reexport",
      specifiers: ["*"],
      line: 5,
    };

    addOutgoingEdge(node, input);
    addIncomingEdge(node, input);
    const indexes = indexed ? new EdgeIndexes() : undefined;

    const named: EdgeInput = {
      ...input,
      specifiers: ["__proto__", "constructor"],
      nameLine: { ["__proto__"]: 7, constructor: 8 },
    };

    addOutgoingEdge(
      node,
      named,
      indexes,
    );

    addIncomingEdge(
      node,
      named,
      indexes,
    );

    assert.deepEqual(node.out[0].specifiers, named.specifiers);
    assert.deepEqual(node.in[0].nameLine, named.nameLine);
    assert.equal(Object.getPrototypeOf(node.out[0].nameLine), Object.prototype);
  });
}

it("preserves positional entry points and array ownership", () => {
  const node = nodeOf();
  const specifiers = ["value"];

  addImport(
    node,
    "leaf.js",
    "import",
    specifiers,
  );

  createImportedByEdges(
    node,
    "leaf.js",
    "import",
    specifiers,
  );

  assert.equal(node.out[0].specifiers, specifiers);
  assert.notEqual(node.in[0].specifiers, specifiers);
});
