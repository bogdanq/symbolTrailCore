import assert from "node:assert/strict";
import { it } from "node:test";
import { createGraphHarness } from "./harness";
import { circleGraph, graphProps } from "./fixtures";
import { visibleTexts, zoom } from "./assertions";

it("previews the hovered neighborhood and restores the pinned neighborhood on leave", async (t) => {
  const h = await createGraphHarness(t);

  await h.render(
    graphProps({
      trace: "symbol",
      selected: "a",
      nodes: ["a", "res", "f"].map((id, depth) => ({
        id,
        label: id,
        depth,
        file: "path.ts",
        type: "symbol",
        declKind: depth === 0 ? "function" : "variable",
      })),
      edges: [
        { from: "res", to: "a", kind: "call", site: { name: "a", line: 2 } },
        { from: "f", to: "res", kind: "ref", site: { name: "res", line: 3 } },
      ],
    }),
  );

  h.frame();

  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["b45309", "e5e7eb"]));

  const distant = h.stats.nodes.find((point) => point.color === "cbd5e1");

  assert.ok(distant);

  assert.deepEqual(h.stats.nodes.map((point) => point.color).sort(), [
    "2563eb",
    "475569",
    "cbd5e1",
  ]);

  assert.ok(visibleTexts(h).includes("call · a():2"));
  assert.ok(!visibleTexts(h).includes("ref · res:3"));

  assert.equal(
    h.container.querySelector('[data-glyph="ƒ:"]')?.textContent,
    "a",
  );

  assert.equal(h.container.querySelectorAll('[data-glyph="x:"]').length, 2);

  const legend = h.container.querySelector(
    '[aria-label="Обозначения типов вершин"]',
  );

  assert.ok(legend);

  assert.deepEqual(
    Array.from(legend.querySelectorAll("li"), (item) => item.textContent),
    ["ƒ: функция", "x: переменная"],
  );

  h.hover(distant);
  h.frame();

  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["0f766e", "e5e7eb"]));

  assert.deepEqual(h.stats.nodes.map((point) => point.color).sort(), [
    "2563eb",
    "475569",
    "475569",
  ]);

  assert.ok(visibleTexts(h).includes("a"));
  assert.ok(visibleTexts(h).includes("ref · res:3"));
  assert.ok(!visibleTexts(h).includes("call · a():2"));

  h.pointer(
    "pointerleave",
    distant,
    "root",
  );

  h.frame();

  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["b45309", "e5e7eb"]));

  await zoom(
    h,
    "дальше",
    40,
  );

  h.frame();
  assert.ok(visibleTexts(h).includes("a"));
  assert.ok(!visibleTexts(h).includes("call · a():2"));
  assert.ok(!visibleTexts(h).includes("ref · res:3"));
});

it("highlights reciprocal arrows and clears hovered nodes after replacing the graph", async (t) => {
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
    new Set(["b45309", "0f766e", "e5e7eb"]),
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
  it(`keeps both directions of the hovered ${type} cycle visible`, async (t) => {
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
    assert.deepEqual(new Set(h.stats.edgeColors), new Set(["fdba74"]));
    await h.update({ selected: "a" });
    h.frame();

    assert.deepEqual(
      new Set(h.stats.edgeColors),
      new Set(["b45309", "0f766e", "fed7aa"]),
    );

    const neighbor = h.stats.nodes.find((point) => point.color === "475569");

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
