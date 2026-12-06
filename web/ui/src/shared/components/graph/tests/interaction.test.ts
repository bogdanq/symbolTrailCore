import assert from "node:assert/strict";
import { it } from "node:test";
import { createGraphHarness } from "./harness";
import { circleGraph } from "./fixtures";
import { selectedPoint, visibleTexts, zoom } from "./assertions";

it("pins a node only inside its circle and opens details explicitly", async (t) => {
  const h = await createGraphHarness(t);
  const selections: string[] = [];
  await h.render(circleGraph((id) => selections.push(id)));
  h.frame();
  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["fdba74"]));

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

  h.frame();

  assert.equal(
    h.container.querySelector('[data-graph-marker="selected"]:not([hidden])'),
    null,
  );

  h.pointer("pointerdown", node);

  await h.React.act(async () => {
    h.pointer(
      "pointerup",
      node,
      "window",
    );
  });

  h.frame();

  assert.ok(
    h.container.querySelector('[data-graph-marker="selected"]:not([hidden])'),
  );

  assert.deepEqual(selections, []);

  const openButton = [...h.container.querySelectorAll("button")].find(
    (button) => button.textContent === "Открыть",
  );

  assert.ok(openButton);
  await h.React.act(async () => openButton.click());
  assert.equal(selections.length, 1);

  await h.update({ selected: selections[0] });
  await h.update({ selected: null });
  h.frame();

  assert.ok(
    h.container.querySelector('[data-graph-marker="selected"]:not([hidden])'),
  );

  const clear = h.container.querySelector(
    'button[aria-label="Снять выделение"]',
  );

  assert.ok(clear instanceof h.window.HTMLButtonElement);
  await h.React.act(async () => clear.click());
  h.frame();

  assert.equal(
    h.container.querySelector('[data-graph-marker="selected"]:not([hidden])'),
    null,
  );
});

it("keeps the selected marker while temporarily previewing other edges", async (t) => {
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
  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["b45309"]));

  assert.equal(
    selections.length,
    0,
    "наведение не выбирает вершину",
  );

  assert.equal(h.canvas().style.cursor, "pointer");

  assert.deepEqual(
    new Set(hoveredNodes.map((point) => point.color)),
    new Set(["475569", "cbd5e1"]),
  );

  assert.deepEqual(
    hoveredNodes.map(({ radius }) => radius),
    idleNodes.map(({ radius }) => radius),
  );

  assert.equal(h.stats.nodeUpdates, 0);

  const selectedRing = h.container.querySelector(
    '[data-graph-marker="selected"]',
  );

  const hoverRing = h.container.querySelector('[data-graph-marker="hovered"]');
  assert.ok(selectedRing?.hasAttribute("hidden"));
  assert.equal(hoverRing?.hasAttribute("hidden"), false);

  const renders = h.stats.renders;
  h.hover(file);
  h.frame();
  assert.equal(h.stats.renders, renders);

  await h.update({ selected: "app:file.ts" });
  h.frame();
  assert.ok(h.stats.nodes.some(({ color }) => color === "2563eb"));
  assert.equal(hoverRing?.hasAttribute("hidden"), true);
  assert.equal(selectedRing?.hasAttribute("hidden"), false);
  await h.update({ selected: null });
  h.frame();
  assert.deepEqual(h.stats.nodes, hoveredNodes);

  h.pointer(
    "pointerleave",
    file,
    "root",
  );

  h.frame();
  assert.deepEqual(h.stats.nodes, idleNodes);
  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["fdba74"]));
  assert.equal(h.canvas().style.cursor, "");
  await h.update({ selected: "app:file.ts" });
  h.frame();
  const pinned = h.stats.nodes;
  assert.equal(selectedRing?.hasAttribute("hidden"), false);
  const selectedPosition = selectedRing?.getAttribute("style");

  h.hover(symbol);
  h.frame();

  assert.deepEqual(h.stats.nodes, pinned);
  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["0f766e"]));
  assert.equal(selectedRing?.getAttribute("style"), selectedPosition);
  assert.equal(hoverRing?.hasAttribute("hidden"), false);
  assert.ok(visibleTexts(h).includes("file.ts"));

  h.hover({ x: 0, y: 0 });
  h.frame();

  assert.deepEqual(h.stats.nodes, pinned);
  assert.ok(hoverRing?.hasAttribute("hidden"));
  assert.deepEqual(new Set(h.stats.edgeColors), new Set(["b45309"]));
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

it("combines small trackpad deltas before drawing the next frame", async (t) => {
  const h = await createGraphHarness(t);
  await h.render(circleGraph());
  h.frame();
  const initial = h.stats.nodes[0].radius;
  const canvas = h.canvas();

  for (const deltaY of [2, 3, 5]) {
    const event = new h.window.WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaY,
    });

    Object.defineProperty(
      event,
      "ctrlKey",
      { value: true },
    );

    canvas.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
  }

  assert.equal(h.stats.renders, 1);
  h.frame();
  const factor = h.stats.nodes[0].radius / initial;
  assert.ok(factor < 1 && factor > 1 / 1.12, `масштаб: ${factor}`);
  assert.equal(h.stats.renders, 2);
  h.frame();
  assert.equal(h.stats.renders, 2);
});

it("reuses label widths across zoom frames", async (t) => {
  const h = await createGraphHarness(t);
  await h.render(circleGraph());
  h.frame();
  const measurements = h.labelMeasurements();
  assert.ok(measurements > 0);

  for (let frame = 0; frame < 3; frame += 1) {
    await zoom(h, "ближе");
    h.frame();
    assert.equal(h.labelMeasurements(), measurements);
  }
});
