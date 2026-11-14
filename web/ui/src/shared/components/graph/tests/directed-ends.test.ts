import assert from "node:assert/strict";
import { it } from "node:test";
import { directedEnds, shiftLine } from "../../graph-layout";

it("preserves positional clipping and handles coincident or overlapping endpoints", () => {
  const clipped = directedEnds(
    0,
    0,
    4,
    0,
    0.5,
    0.5,
    0,
    0.4,
  );

  assert.ok(clipped);
  assert.equal(clipped.x1, 0.5);
  assert.equal(clipped.tipX, 3.5);
  assert.equal(clipped.x2, 3.1);
  assert.equal(clipped.head, 0.4);

  assert.equal(
    directedEnds(
      0,
      0,
      0,
      0,
      0.5,
      0.5,
      0,
      0.4,
    ),
    null,
  );

  assert.equal(
    directedEnds(
      0,
      0,
      0.5,
      0,
      0.5,
      0.5,
      0,
      0.4,
    ),
    null,
  );

  assert.deepEqual(
    shiftLine(
      0,
      0,
      4,
      0,
      0.25,
    ),
    { x1: 0, y1: 0.25, x2: 4, y2: 0.25 },
  );
});
