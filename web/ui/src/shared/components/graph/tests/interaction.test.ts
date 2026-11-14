import assert from "node:assert/strict";
import { it } from "node:test";
import { createGraphHarness } from "./harness";
import { circleGraph } from "./fixtures";
import { labelStyles, selectedPoint } from "./assertions";

it("uses equal circles for all node types and selects only inside the circle", async (t) => {
  const h = await createGraphHarness(t);
  const selections: string[] = [];
  await h.render(circleGraph((id) => selections.push(id)));
  h.frame();
  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["c2410c"]));

  assert.deepEqual(
    new Set(h.stats.nodes.map((node) => node.color)),
    new Set(["0ea5e9"]),
  );

  assert.equal(new Set(h.stats.nodes.map((node) => node.radius)).size, 1);
  const node = h.stats.nodes[0];

  const corner = {
    x: node.x + node.radius * 0.8,
    y: node.y + node.radius * 0.8,
  };

  h.pointer("pointerdown", corner);

  h.pointer(
    "pointerup",
    corner,
    "window",
  );

  assert.equal(
    selections.length,
    0,
    "угол вокруг круга не выбирает вершину",
  );

  h.pointer("pointerdown", node);

  h.pointer(
    "pointerup",
    node,
    "window",
  );

  assert.equal(
    selections.length,
    1,
    "центр круга выбирает вершину",
  );
});

it("previews hover without selection and restores selection after leaving", async (t) => {
  const h = await createGraphHarness(t);
  const selections: string[] = [];
  await h.render(circleGraph((id) => selections.push(id)));
  h.frame();
  const idleNodes = h.stats.nodes;
  const file = await selectedPoint(h, "app:file.ts");
  const symbol = await selectedPoint(h, "app:symbol");
  await h.update({ selected: null });
  h.frame();
  h.hover(file);
  h.frame();
  const hoveredNodes = h.stats.nodes;
  const hoveredLabels = labelStyles(h);
  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["b45309"]));

  assert.equal(
    selections.length,
    0,
    "наведение не выбирает вершину",
  );

  assert.equal(h.canvas().style.cursor, "pointer");

  assert.deepEqual(
    new Set(hoveredNodes.map((point) => point.color)),
    new Set(["2563eb", "b45309", "c7d2fe"]),
  );

  const renders = h.stats.renders;
  h.hover(file);
  h.frame();
  assert.equal(h.stats.renders, renders);

  h.pointer(
    "pointerleave",
    file,
    "root",
  );

  h.frame();
  assert.deepEqual(h.stats.nodes, idleNodes);
  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["c2410c"]));
  assert.equal(h.canvas().style.cursor, "");
  await h.update({ selected: "app:file.ts" });
  h.frame();
  assert.deepEqual(h.stats.nodes, hoveredNodes);
  assert.deepEqual(labelStyles(h), hoveredLabels);
  h.hover(symbol);
  h.frame();
  const preview = h.stats.nodes;
  assert.ok(preview.some((point) => point.color === "0f766e"));
  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["0f766e"]));
  await h.update({ selected: "repo" });
  h.frame();
  assert.deepEqual(h.stats.nodes, preview);
  h.hover({ x: 0, y: 0 });
  h.frame();

  assert.deepEqual(
    new Set(h.stats.nodes.map((point) => point.color)),
    new Set(["2563eb", "c7d2fe"]),
  );

  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["fed7aa"]));
});

it("returns to the selected highlight when dragging and does not select on release", async (t) => {
  const h = await createGraphHarness(t);
  const selections: string[] = [];
  await h.render(circleGraph((id) => selections.push(id)));
  const file = await selectedPoint(h, "app:file.ts");
  const symbol = await selectedPoint(h, "app:symbol");
  await h.update({ selected: "repo" });
  h.frame();

  const colors = h.stats.nodes.map((point) => point.color);

  h.hover(file);
  h.pointer("pointerdown", file);
  h.hover(symbol);
  h.frame();

  assert.deepEqual(
    h.stats.nodes.map((point) => point.color),
    colors,
  );

  h.pointer(
    "pointerup",
    symbol,
    "window",
  );

  assert.equal(
    selections.length,
    0,
    "перетаскивание не выбирает вершину",
  );
});
