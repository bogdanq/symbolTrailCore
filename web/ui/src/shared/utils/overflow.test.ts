import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { OVERFLOW_INLINE, overflowMode } from "./overflow.ts";

describe("overflowMode", () => {
  it("hides an empty list", () => {
    assert.equal(overflowMode(0), "empty");
  });

  it("keeps a short list on one line", () => {
    assert.equal(overflowMode(1), "inline");
    assert.equal(overflowMode(OVERFLOW_INLINE), "inline");
  });

  it("opens a long list in a popup", () => {
    assert.equal(overflowMode(OVERFLOW_INLINE + 1), "popup");
  });
});
