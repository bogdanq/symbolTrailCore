import assert from "node:assert/strict";
import { it } from "node:test";

import { isGraphPage } from "./handlers.ts";

it("accepts hierarchy metadata and rejects malformed paths", () => {
  const node = { id: "app:dir/remote/src", type: "file", label: "src" };

  const page = {
    nodes: [node],
    edges: [],
    heat: [],
    layout: "graph",
    totalNodes: 1,
    totalEdges: 0,
    cycles: 0,
  };

  assert.equal(isGraphPage(page), true);

  assert.equal(isGraphPage({ ...page, layout: ["graph"] }), false);

  assert.equal(
    isGraphPage({ ...page, nodes: [{ ...node, type: ["file"] }] }),
    false,
  );

  assert.equal(
    isGraphPage({
      ...page,
      nodes: [{ ...node, repo: "remote", folder: "src" }],
    }),
    true,
  );

  for (const key of ["repo", "file", "folder"]) {
    for (const value of [null, 1, {}]) {
      assert.equal(
        isGraphPage({ ...page, nodes: [{ ...node, [key]: value }] }),
        false,
      );
    }
  }
});
