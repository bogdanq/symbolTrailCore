import assert from "node:assert/strict";
import { it } from "node:test";

import type { FileSlice } from "@/api/files/types";
import { layoutGraph } from "@/shared/components/graph/layout/graph";
import { mapView } from "./graph.ts";

it("nests directory navigation targets under their actual repository", () => {
  const file: FileSlice = {
    repo: "app",
    id: "src/feature/main.ts",
    absPath: "/app/src/feature/main.ts",
    size: 1,
    in: [],
    out: [
      {
        to: "lib/utils/helper.ts",
        kind: "import",
        repo: "remote",
        specifiers: [],
      },
    ],
    exports: {},
  };

  const graph = mapView(
    "app",
    "src/feature",
    [file],
    [],
    false,
  );

  const target = graph.nodes.find((node) => node.id === "app:dir/remote/lib");

  const source = graph.nodes.find((node) => node.id === "app:dir/src/feature");

  assert.ok(target);
  assert.equal(target.repo, "remote");
  assert.equal(target.folder, "lib");
  assert.equal(source?.repo, "app");
  assert.equal(source?.folder, "src/feature");

  assert.deepEqual(graph.directories?.get(target.id), {
    repo: "remote",
    path: "lib",
  });

  assert.deepEqual(graph.edges, [
    { from: source?.id, to: target.id, kind: "import" },
  ]);

  const laid = layoutGraph(graph.nodes);

  const frame = laid.frames.find(
    (item) => item.kind === "repo" && item.label === "remote",
  );

  const point = laid.points.find((item) => item.id === target.id);

  assert.ok(frame);
  assert.ok(point);
  assert.ok(Math.abs(point.x - frame.x) + point.span / 2 <= frame.w / 2);
  assert.ok(Math.abs(point.y - frame.y) + point.span / 2 <= frame.h / 2);

  assert.equal(
    laid.frames.some((item) => item.label === "dir"),
    false,
  );
});
