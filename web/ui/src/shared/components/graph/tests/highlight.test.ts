import assert from "node:assert/strict";
import { it } from "node:test";
import { createGraphHarness } from "./harness";
import { circleGraph, graphProps } from "./fixtures";
import { visibleTexts } from "./assertions";

it("distinguishes reciprocal directions and clears hovered nodes after replacing the graph", async (t) => {
  const h = await createGraphHarness(t);
  const graph = circleGraph();

  await h.render({
    ...graph,
    edges: [
      ...graph.edges,
      { from: "app:file.ts", to: "app:symbol" },
      { from: "repo", to: "app:file.ts" },
    ],
    selected: "app:symbol",
  });

  h.frame();

  assert.deepEqual(
    new Set(h.stats.edgeColors),
    new Set(["b45309", "0f766e", "e2e8f0"]),
  );

  h.hover(h.stats.nodes[1]);
  h.frame();

  await h.render(
    graphProps({
      nodes: [{ id: "repository", label: "repository", type: "repo" }],
    }),
  );

  h.frame();
  assert.equal(h.stats.borders.length, 0);

  assert.equal(
    visibleTexts(h).filter((text) => text === "repository").length,
    1,
  );

  assert.equal(h.canvas().style.cursor, "");
});

for (const type of ["repo", "file"] as const) {
  it(`preserves directional cycle colors during ${type} hover and selection`, async (t) => {
    const h = await createGraphHarness(t);

    await h.render(
      graphProps({
        layout: type === "repo" ? "graph" : "folders",
        nodes: ["a", "b", "c"].map((id) => ({
          id,
          label: id,
          type,
          ...(type === "file" ? { repo: "app", file: `src/${id}.ts` } : {}),
        })),
        edges: [
          { from: "a", to: "b", cycle: true },
          { from: "b", to: "a", cycle: true },
          { from: "b", to: "c", cycle: true },
          { from: "c", to: "b", cycle: true },
        ],
      }),
    );

    h.frame();
    assert.deepEqual(new Set(h.stats.edgeColors), new Set(["c2410c"]));
    await h.update({ selected: "a" });
    h.frame();

    assert.deepEqual(
      new Set(h.stats.edgeColors),
      new Set(["b45309", "0f766e", "fed7aa"]),
    );

    const neighbor = h.stats.nodes.find((point) => point.color === "6d28d9");

    assert.ok(neighbor);
    h.hover(neighbor);
    h.frame();

    assert.deepEqual(
      new Set(h.stats.edgeColors),
      new Set(["b45309", "0f766e"]),
    );

    h.pointer(
      "pointerleave",
      neighbor,
      "root",
    );

    h.frame();

    assert.deepEqual(
      new Set(h.stats.edgeColors),
      new Set(["b45309", "0f766e", "fed7aa"]),
    );
  });
}
