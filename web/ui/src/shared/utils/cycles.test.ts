import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cycleComponentCount, cycleEdgeKeys } from "./cycles.ts";

describe("cycleEdgeKeys", () => {
  it("marks both edges of a two-node cycle", () => {
    const keys = cycleEdgeKeys([
      { from: "a", to: "b" },
      { from: "b", to: "a" },
    ]);

    assert.equal(keys.has("a\0b"), true);
    assert.equal(keys.has("b\0a"), true);
  });

  it("marks nothing on a one-way chain", () => {
    const keys = cycleEdgeKeys([
      { from: "a", to: "b" },
      { from: "b", to: "c" },
    ]);

    assert.equal(keys.size, 0);
  });

  it("marks a self-loop", () => {
    const keys = cycleEdgeKeys([{ from: "a", to: "a" }]);

    assert.equal(keys.has("a\0a"), true);
    assert.equal(keys.size, 1);
  });

  it("keeps only the edges that close the cycle", () => {
    const keys = cycleEdgeKeys([
      { from: "a", to: "b" },
      { from: "b", to: "c" },
      { from: "c", to: "b" },
    ]);

    assert.equal(keys.has("b\0c"), true);
    assert.equal(keys.has("c\0b"), true);
    assert.equal(keys.has("a\0b"), false);
    assert.equal(keys.size, 2);
  });

  it("does not mix edges of two cycles", () => {
    const keys = cycleEdgeKeys([
      { from: "a", to: "b" },
      { from: "b", to: "a" },
      { from: "c", to: "d" },
      { from: "d", to: "c" },
      { from: "b", to: "c" },
    ]);

    assert.equal(keys.has("a\0b"), true);
    assert.equal(keys.has("b\0a"), true);
    assert.equal(keys.has("c\0d"), true);
    assert.equal(keys.has("d\0c"), true);
    assert.equal(keys.has("b\0c"), false);
    assert.equal(keys.has("a\0c"), false);
    assert.equal(keys.size, 4);
  });
});

describe("cycleComponentCount", () => {
  it("counts one cycle for two nodes that import each other", () => {
    assert.equal(
      cycleComponentCount([
        { from: "a", to: "b" },
        { from: "b", to: "a" },
      ]),
      1,
    );
  });

  it("counts two separate cycles", () => {
    assert.equal(
      cycleComponentCount([
        { from: "a", to: "b" },
        { from: "b", to: "a" },
        { from: "c", to: "d" },
        { from: "d", to: "c" },
      ]),
      2,
    );
  });

  it("counts a self-loop as one cycle", () => {
    assert.equal(cycleComponentCount([{ from: "a", to: "a" }]), 1);
  });

  it("counts nothing on a one-way chain", () => {
    assert.equal(
      cycleComponentCount([
        { from: "a", to: "b" },
        { from: "b", to: "c" },
      ]),
      0,
    );
  });
});
