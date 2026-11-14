import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { layoutHeat } from "../../graph-layout";

describe("layoutHeat", () => {
  it("nests heat files while preserving metric sizes and empty inputs", () => {
    const laid = layoutHeat([
      {
        id: "app:src/feature/a.ts",
        label: "a",
        lines: 100,
        shas: 3,
        size: 800,
      },
      { id: "app:src/feature/b.ts", label: "b", lines: 25, shas: 1, size: 400 },
      { id: "app:src/other/c.ts", label: "c", lines: null, shas: 0, size: 9 },
    ]);

    const byId = new Map(laid.points.map((point) => [point.id, point]));

    assert.equal(byId.get("app:src/feature/a.ts")?.span, 3);
    assert.equal(byId.get("app:src/feature/b.ts")?.span, 1.5);

    assert.ok(
      Math.abs((byId.get("app:src/other/c.ts")?.span ?? 0) - 0.9) < 1e-9,
    );

    for (const label of ["app", "src", "feature", "other"]) {
      const frame = laid.frames.find((item) => item.label === label);

      assert.ok(frame, label);

      const point = laid.points.find((item) => item.id.includes(`/${label}/`));

      if (point !== undefined) {
        assert.ok(
          Math.abs(point.x - frame.x) + point.span / 2 <= frame.w / 2 + 1e-9,
        );

        assert.ok(
          Math.abs(point.y - frame.y) + point.span / 2 <= frame.h / 2 + 1e-9,
        );
      }
    }

    assert.deepEqual(layoutHeat([]), { points: [], frames: [] });
  });

  it("keeps one point when two share an id", () => {
    const laid = layoutHeat([
      { id: "a.js", label: "a", lines: 4, shas: 1, size: 8 },
      { id: "a.js", label: "a", lines: 9, shas: 2, size: 16 },
    ]);

    assert.equal(laid.points.length, 1);
    assert.equal(laid.points[0]?.id, "a.js");
  });
});
