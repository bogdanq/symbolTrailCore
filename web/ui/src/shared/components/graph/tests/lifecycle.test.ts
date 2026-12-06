import assert from "node:assert/strict";
import { it } from "node:test";
import { createGraphHarness } from "./harness";
import { circleGraph, graphProps } from "./fixtures";
import { selectedPoint, settle, zoom } from "./assertions";

it("keeps the loading indicator visible until the first rendered frame", async (t) => {
  const h = await createGraphHarness(t);
  await h.render(circleGraph());
  const indicator = h.container.querySelector('[role="status"]');
  assert.match(indicator?.textContent ?? "", /Загрузка графа/);
  assert.equal(h.container.querySelector("canvas"), null);
  h.stepFrame();
  assert.equal(h.container.querySelector("canvas"), null);
  h.stepFrame();
  assert.equal(indicator?.isConnected, true);
  assert.equal(h.stats.renders, 0);
  h.stepFrame();
  assert.equal(h.stats.renders, 1);
  assert.equal(indicator?.isConnected, false);
});

it("centers the home symbol at startup and keeps the view on later selection", async (t) => {
  const h = await createGraphHarness(t);
  const graph = circleGraph();

  await h.render(
    graphProps({
      trace: "symbol",
      home: { kind: "node", id: "app:symbol" },
    }),
  );

  await h.update({ nodes: graph.nodes, edges: graph.edges });
  h.frame();

  const selected = h.stats.nodes.find(({ color }) => color === "2563eb");

  const { width, height } = h.canvas().getBoundingClientRect();

  assert.ok(selected);
  assert.equal(Math.round(selected.x), width / 2);
  assert.equal(Math.round(selected.y), height / 2);
  assert.equal(h.stats.visibleNodes, graph.nodes.length);

  const other = await selectedPoint(h, "app:file.ts");

  assert.notDeepEqual(
    [Math.round(other.x), Math.round(other.y)],
    [width / 2, height / 2],
  );
});

it("shows a graph error when WebGL cannot start", async (t) => {
  const h = await createGraphHarness(t);
  h.stats.failStartup = true;
  await h.render(circleGraph());
  h.frame();

  assert.match(
    h.container.querySelector('[role="alert"]')?.textContent ?? "",
    /Не удалось запустить граф/,
  );

  assert.equal(h.container.querySelector('[role="status"]'), null);
  assert.equal(h.container.querySelector("canvas, button"), null);
});

it("cancels pending frames and zoom updates on unmount and recreates an independent scene", async (t) => {
  const h = await createGraphHarness(t);
  await h.render(circleGraph());
  h.frame();
  const canvas = h.canvas();
  const meshIds = h.stats.meshIds;
  const renders = h.stats.renders;
  await zoom(h, "ближе");
  await h.unmount();
  h.frame();
  await settle(h);
  assert.equal(h.stats.renders, renders);
  assert.equal(canvas.isConnected, false);
  assert.equal(h.container.childElementCount, 0);
  await h.render(circleGraph());
  h.frame();
  assert.equal(h.stats.renders, renders + 1);
  assert.notDeepEqual(h.stats.meshIds, meshIds);
});
