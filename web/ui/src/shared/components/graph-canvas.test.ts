import assert from "node:assert/strict";
import { it } from "node:test";
import { createGraphHarness } from "./graph/tests/harness";
import { largeGraph } from "./graph/tests/fixtures";
import { labelStyles, settle, zoom } from "./graph/tests/assertions";

it("renders graph changes and panning while leaving an idle scene untouched", async (t) => {
  const h = await createGraphHarness(t);
  const props = largeGraph();
  await h.render(props);
  h.frame();
  assert.equal(h.stats.renders, 1);
  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["d1d5db"]));

  assert.ok(
    h.stats.visibleNodes > 0 && h.stats.visibleNodes < props.nodes.length / 4,
  );

  assert.ok(h.stats.projects <= h.stats.visibleNodes * 2);
  h.frame();
  assert.equal(h.stats.renders, 1);
  await h.update({ heat: [] });
  h.frame();
  assert.equal(h.stats.renders, 1);
  const initial = labelStyles(h);
  assert.ok(initial.length > 0 && initial.length < 1000);
  assert.match(h.container.textContent ?? "", /file-\d+\.ts/);

  h.pointer(
    "pointerdown",
    { x: 100, y: 100 },
    "root",
  );

  h.pointer(
    "pointermove",
    { x: 140, y: 120 },
    "window",
  );

  h.frame();
  assert.equal(h.stats.renders, 2);
  assert.notDeepEqual(labelStyles(h), initial);
  h.frame();
  assert.equal(h.stats.renders, 2);

  h.pointer(
    "pointerup",
    { x: 140, y: 120 },
    "window",
  );
});

it("reuses buffers for selection, zoom and context restoration", async (t) => {
  const h = await createGraphHarness(t);
  await h.render(largeGraph());
  h.frame();
  const meshIds = h.stats.meshIds;
  await h.update({ selected: "node-500" });
  h.frame();
  assert.equal(h.stats.renders, 2);
  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["b45309", "0f766e"]));
  assert.deepEqual(h.stats.meshIds, meshIds);
  await zoom(h, "ближе");
  h.frame();
  assert.equal(h.stats.renders, 3);
  assert.equal(h.stats.edgeColorUpdates, 0);
  assert.deepEqual(h.stats.meshIds, meshIds);
  await settle(h);
  h.frame();
  assert.equal(h.stats.renders, 3);
  h.canvas().dispatchEvent(new h.window.Event("webglcontextrestored"));
  h.frame();
  assert.equal(h.stats.renders, 4);
});

it("replaces partial node writes with a full upload when the graph changes before a frame", async (t) => {
  const h = await createGraphHarness(t);
  const props = largeGraph();
  await h.render({ ...props, selected: "node-500" });
  h.frame();
  const meshIds = h.stats.meshIds;
  await h.update({ selected: "node-501" });

  const nodes = props.nodes.map((node, index) =>
    index === 0 ? { ...node, id: "replacement" } : node,
  );

  await h.update({ nodes });
  h.frame();
  assert.equal(h.stats.meshIds[0], meshIds[0]);
  assert.equal(h.stats.nodeUpdates, nodes.length * 16);
  assert.equal(h.stats.nodeColors, nodes.length * 3);
});
