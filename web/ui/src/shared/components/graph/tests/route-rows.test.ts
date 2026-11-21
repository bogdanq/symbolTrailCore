import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { rowLanes, routeRow } from "../routing/route";
import type { LinePart, RowEnd } from "../routing/types";

const HALF = 0.36;

function end(fromX: number, toX: number, fromY = 0, toY = 0): RowEnd {
  return {
    fromX,
    fromY,
    toX,
    toY,
    fromHalf: HALF,
    toHalf: HALF,
  };
}

function arrowOf(parts: LinePart[] | null): LinePart | undefined {
  return parts?.find((part) => part.arrow);
}

function laneY(parts: LinePart[] | null): number {
  let y = Number.POSITIVE_INFINITY;

  for (const part of parts ?? []) {
    y = Math.min(
      y,
      part.y1,
      part.y2,
    );
  }

  return y;
}

describe("rowLanes and routeRow", () => {
  it("routes independent rows without scanning centers from the whole graph", () => {
    const count = 800;
    let reads = 0;

    const edges = Array.from({ length: count }, (_, index) =>
      end(
        0,
        8,
        index * 2,
        index * 2,
      ),
    );

    const centers = edges.map((edge) => ({
      x: 4,
      get y() {
        reads += 1;

        return edge.fromY;
      },
    }));

    const lanes = rowLanes(edges, centers);

    assert.equal(lanes.length, count);

    for (let index = 0; index < count; index += 1) {
      assert.equal(typeof lanes[index], "number");

      assert.equal(
        laneY(
          routeRow(
            edges[index],
            lanes[index]!,
            0.5,
            0.4,
          ),
        ),
        index * 2 - HALF - 0.5 - 0.04,
      );
    }

    assert.ok(reads < count * 16, `прочитано координат: ${reads}`);
  });

  it("checks adjacent row buckets at positive and negative boundaries", () => {
    for (const y of [-0.25, 0, 0.25]) {
      const lanes = rowLanes(
        [
          end(
            0,
            8,
            y,
            y,
          ),
        ],
        [{ x: 4, y: y + 0.25 }],
      );

      assert.equal(typeof lanes[0], "number");
    }
  });

  it("keeps a neighbor edge on the shared axis", () => {
    const lanes = rowLanes(
      [end(0, 4)],
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
      ],
    );

    assert.equal(lanes[0], null);
  });

  it("lifts an import that crosses another file", () => {
    const lanes = rowLanes(
      [end(0, 8)],
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 8, y: 0 },
      ],
    );

    assert.equal(typeof lanes[0], "number");

    const parts = routeRow(
      end(0, 8),
      lanes[0]!,
      0.5,
      0.4,
    );

    const arrow = arrowOf(parts);

    assert.ok(arrow);
    assert.ok(arrow.y2 > arrow.y1);
    assert.ok(Math.abs(arrow.x2 - 8) <= HALF);
    assert.ok(laneY(parts) < -HALF);
  });

  it("shares one lane when several files import the same target", () => {
    const lanes = rowLanes(
      [end(0, 8), end(4, 8)],
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 8, y: 0 },
      ],
    );

    assert.equal(typeof lanes[0], "number");
    assert.equal(typeof lanes[1], "number");
    assert.equal(lanes[0], lanes[1]);

    assert.ok(
      arrowOf(
        routeRow(
          end(0, 8),
          lanes[0]!,
          0.5,
          0.4,
        ),
      ),
    );

    assert.ok(
      arrowOf(
        routeRow(
          end(4, 8),
          lanes[1]!,
          0.5,
          0.4,
        ),
      ),
    );
  });

  it("separates buses that run to different files", () => {
    const lanes = rowLanes(
      [end(0, 8), end(0, 12)],
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 8, y: 0 },
        { x: 12, y: 0 },
      ],
    );

    assert.ok(lanes[1]! > lanes[0]!);
  });

  it("leaves a vertical edge straight", () => {
    const lanes = rowLanes(
      [
        end(
          0,
          0,
          0,
          3,
        ),
      ],
      [
        { x: 0, y: 0 },
        { x: 0, y: 3 },
      ],
    );

    assert.equal(lanes[0], null);
  });
});
