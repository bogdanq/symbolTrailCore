import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { layoutFolders, layoutGraph, layoutHeat, routeRows } from "./graph-layout.ts";
import type { LinePart, RowEnd } from "./graph-layout.ts";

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
    y = Math.min(y, part.y1, part.y2);
  }

  return y;
}

describe("routeRows", () => {
  it("keeps a neighbor edge on the shared axis", () => {
    const routed = routeRows(
      [end(0, 4)],
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
      ],
      0.5,
      0.4,
    );

    assert.equal(routed[0], null);
  });

  it("lifts an import that crosses another file", () => {
    const routed = routeRows(
      [end(0, 8)],
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 8, y: 0 },
      ],
      0.5,
      0.4,
    );
    const arrow = arrowOf(routed[0] ?? null);

    assert.ok(arrow);
    assert.ok(arrow.y2 > arrow.y1);
    assert.ok(Math.abs(arrow.x2 - 8) <= HALF);
    assert.ok(laneY(routed[0] ?? null) < -HALF);
  });

  it("shares one lane when several files import the same target", () => {
    const routed = routeRows(
      [end(0, 8), end(4, 8)],
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 8, y: 0 },
      ],
      0.5,
      0.4,
    );

    assert.equal(laneY(routed[0] ?? null), laneY(routed[1] ?? null));
    assert.ok(arrowOf(routed[0] ?? null));
    assert.ok(arrowOf(routed[1] ?? null));
  });

  it("separates buses that run to different files", () => {
    const routed = routeRows(
      [end(0, 8), end(0, 12)],
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 8, y: 0 },
        { x: 12, y: 0 },
      ],
      0.5,
      0.4,
    );

    assert.ok(laneY(routed[1] ?? null) < laneY(routed[0] ?? null));
  });

  it("leaves a vertical edge straight", () => {
    const routed = routeRows(
      [end(0, 0, 0, 3)],
      [
        { x: 0, y: 0 },
        { x: 0, y: 3 },
      ],
      0.5,
      0.4,
    );

    assert.equal(routed[0], null);
  });
});

describe("layoutGraph", () => {
  it("spaces neighboring ranks by the layer step", () => {
    const laid = layoutGraph(
      [
        { id: "a", label: "a", type: "repo" },
        { id: "b", label: "b", type: "repo" },
      ],
      [{ from: "a", to: "b" }],
    );
    const byId = new Map(laid.points.map((point) => [point.id, point]));
    const left = byId.get("a");
    const right = byId.get("b");

    assert.ok(left);
    assert.ok(right);
    assert.equal(laid.points.length, 2);
    assert.equal(Math.abs(right.x - left.x), 2.4);
  });
});

describe("layoutFolders", () => {
  it("keeps the snapshot name as the outer folder", () => {
    const laid = layoutFolders([
      {
        id: "mobile:features/calendar/table/columns.tsx",
        label: "columns.tsx",
        type: "file",
        file: "features/calendar/table/columns.tsx",
      },
      {
        id: "mobile:features/calendar/table/table.tsx",
        label: "table.tsx",
        type: "file",
        file: "features/calendar/table/table.tsx",
      },
      {
        id: "cpa-front:src/App.tsx",
        label: "App.tsx",
        type: "file",
        file: "src/App.tsx",
      },
    ]);
    const names = laid.frames.map((frame) => frame.label);

    assert.equal(names.includes("mobile"), true);
    assert.equal(names.includes("cpa-front"), true);
    assert.equal(
      names.some((name) => name.includes("mobile:") || name.includes("cpa-front:")),
      false,
    );
  });
});

describe("layoutHeat", () => {
  it("keeps one point when two share an id", () => {
    const laid = layoutHeat([
      { id: "a.js", label: "a", lines: 4, shas: 1, size: 8 },
      { id: "a.js", label: "a", lines: 9, shas: 2, size: 16 },
    ]);

    assert.equal(laid.length, 1);
    assert.equal(laid[0]?.id, "a.js");
  });
});
