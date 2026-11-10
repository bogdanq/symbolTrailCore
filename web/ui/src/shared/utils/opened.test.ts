import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { openedOnLine } from "./opened.ts";

describe("openedOnLine", () => {
  it("marks the name at a 1-based column", () => {
    const opened = openedOnLine("const foo = 1", "foo");

    assert.deepEqual(opened, { column: 7, span: 3 });
  });

  it("picks the nth ident on the line", () => {
    assert.deepEqual(openedOnLine("foo(foo)", "foo", 0), {
      column: 1,
      span: 3,
    });
    assert.deepEqual(openedOnLine("foo(foo)", "foo", 1), {
      column: 5,
      span: 3,
    });
  });

  it("skips a longer ident that only contains the name", () => {
    assert.equal(openedOnLine("const foobar = 1", "foo"), undefined);
  });

  it("returns nothing when the name is missing", () => {
    assert.equal(openedOnLine("const bar = 1", "foo"), undefined);
    assert.equal(openedOnLine("foo()", ""), undefined);
    assert.equal(openedOnLine("foo(foo)", "foo", 2), undefined);
  });
});
