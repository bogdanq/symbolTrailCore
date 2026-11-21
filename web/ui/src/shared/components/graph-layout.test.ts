import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { layoutGraph } from "./graph/layout/graph";

describe("layoutGraph", () => {
  it("places repository nodes without redundant frames", () => {
    const laid = layoutGraph([
      { id: "a", label: "a", type: "repo" },
      { id: "b", label: "b", type: "repo" },
    ]);

    const byId = new Map(laid.points.map((point) => [point.id, point]));
    const left = byId.get("a");
    const right = byId.get("b");

    assert.ok(left);
    assert.ok(right);
    assert.equal(laid.points.length, 2);
    assert.deepEqual(laid.frames, []);

    assert.ok(
      Math.abs(left.x - right.x) >= (left.span + right.span) / 2 ||
        Math.abs(left.y - right.y) >= (left.span + right.span) / 2,
    );
  });

  it("nests symbols by repo, folders and file even for a single declaration", () => {
    const laid = layoutGraph([
      {
        id: "app:opaque//one",
        label: "one",
        type: "symbol",
        file: "src/feature/a.ts",
      },
      {
        id: "app:opaque//two",
        label: "two",
        type: "symbol",
        file: "src/feature/a.ts",
      },
      {
        id: "app:opaque//three",
        label: "three",
        type: "symbol",
        file: "src/feature/b.ts",
      },
    ]);

    const find = (label: string) => {
      const frame = laid.frames.find((item) => item.label === label);

      assert.ok(frame, label);

      return frame;
    };

    const ancestors = [find("app"), find("src"), find("feature")];

    for (const name of ["a.ts", "b.ts"]) {
      const file = find(name);
      assert.equal(file.kind, "file");

      for (const parent of ancestors) {
        assert.ok(
          Math.abs(file.x - parent.x) + file.w / 2 <= parent.w / 2 + 1e-9,
        );

        assert.ok(
          Math.abs(file.y - parent.y) + file.h / 2 <= parent.h / 2 + 1e-9,
        );
      }
    }

    assert.equal(laid.points.length, 3);

    assert.equal(
      laid.frames.some((frame) => frame.label.includes("opaque")),
      false,
    );
  });
});

describe("folder hierarchy", () => {
  it("packs files in both dimensions instead of a vertical column", () => {
    const nodes = Array.from({ length: 100 }, (_, index) => ({
      id: `repo:src/file-${index}.ts`,
      label: `file-${index}.ts`,
      type: "file" as const,
      file: `src/file-${index}.ts`,
    }));

    const laid = layoutGraph(nodes);

    const xs = laid.points.map((point) => point.x);

    const ys = laid.points.map((point) => point.y);

    const width = Math.max(...xs) - Math.min(...xs);
    const height = Math.max(...ys) - Math.min(...ys);

    assert.equal(laid.points.length, nodes.length);
    assert.ok(new Set(xs).size >= 3);
    assert.ok(new Set(ys).size >= 3);
    assert.ok(height <= width * 1.5, `${width} × ${height}`);
    assert.deepEqual(layoutGraph([...nodes].reverse()), laid);
  });

  it("keeps nested folders inside their repo without overlapping siblings", () => {
    const nodes = [
      "repo:src/a.ts",
      "repo:src/b.ts",
      "repo:test/a.ts",
      "repo:test/b.ts",
    ].map((id) => ({ id, label: id, type: "file" as const }));

    const laid = layoutGraph([...nodes, nodes[0]]);

    const repo = laid.frames.find((frame) => frame.label === "repo");

    const src = laid.frames.find((frame) => frame.label === "src");

    const test = laid.frames.find((frame) => frame.label === "test");

    assert.ok(repo);
    assert.ok(src);
    assert.ok(test);
    assert.equal(laid.points.length, nodes.length);

    for (const frame of [src, test]) {
      assert.ok(frame.x - frame.w / 2 >= repo.x - repo.w / 2);
      assert.ok(frame.x + frame.w / 2 <= repo.x + repo.w / 2);
      assert.ok(frame.y - frame.h / 2 >= repo.y - repo.h / 2);
      assert.ok(frame.y + frame.h / 2 <= repo.y + repo.h / 2);
    }

    assert.ok(
      Math.abs(src.x - test.x) >= (src.w + test.w) / 2 ||
        Math.abs(src.y - test.y) >= (src.h + test.h) / 2,
    );

    assert.deepEqual(layoutGraph([]), { points: [], frames: [] });
  });

  it("keeps the snapshot name as the outer folder", () => {
    const laid = layoutGraph([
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
      names.some(
        (name) => name.includes("mobile:") || name.includes("cpa-front:"),
      ),
      false,
    );
  });
});
