import assert from "node:assert/strict";
import { it } from "node:test";
import { createGraphHarness } from "./harness";
import { deepGraph, graphProps, nestedGraph } from "./fixtures";
import { checkBorders, labels, settle, visibleTexts, zoom } from "./assertions";

it("renders repo, folder and file labels in graph, folders and heat modes", async (t) => {
  const h = await createGraphHarness(t);

  for (const layout of ["graph", "folders", "heat"] as const) {
    await h.render(nestedGraph(layout));
    h.frame();

    if (layout !== "heat")
      assert.ok(h.stats.nodes.every((point) => point.color === "0ea5e9"));

    for (const text of ["project", "src", "feature"])
      assert.ok(visibleTexts(h).includes(text), `${layout}: ${text}`);

    if (layout !== "heat") {
      assert.ok(visibleTexts(h).includes("a.ts"));
      assert.ok(visibleTexts(h).includes("b.ts"));
    }

    if (layout === "heat") {
      const heat = h.stats.nodes;
      await h.update({ selected: "project:src/feature/a.ts" });
      h.frame();
      assert.deepEqual(h.stats.nodes, heat);

      assert.ok(
        h.container.querySelector(
          '[data-graph-marker="selected"]:not([hidden])',
        ),
      );
    }
  }
});

it("relayouts unchanged ids when folder metadata changes, preserving an empty folder", async (t) => {
  const h = await createGraphHarness(t);

  for (const folder of [undefined, ""]) {
    await h.render(
      graphProps({
        nodes: [
          {
            id: "project:dir/src",
            label: "target",
            type: "file",
            repo: "owner",
            folder,
          },
        ],
      }),
    );

    h.frame();
    assert.ok(visibleTexts(h).includes("owner"));
    assert.equal(visibleTexts(h).includes("dir"), folder === undefined);
  }
});

it("keeps folder names at minimum zoom and vertex names one level closer", async (t) => {
  const h = await createGraphHarness(t);

  await h.render(
    graphProps({
      nodes: [{ id: "src/file.ts", label: "file.ts", type: "file" }],
    }),
  );

  h.frame();

  await zoom(
    h,
    "дальше",
    7,
  );

  h.frame();
  assert.ok(visibleTexts(h).includes("src"));
  assert.ok(visibleTexts(h).includes("file.ts"));

  await zoom(
    h,
    "дальше",
    40,
  );

  h.frame();
  assert.deepEqual(visibleTexts(h), ["src"]);
});

it("keeps labels in sync with wheel zoom and refreshes geometry after the gesture", async (t) => {
  const h = await createGraphHarness(t);

  const nodes = ["file.ts", "other.ts"].map((label) => ({
    id: `src/${label}`,
    label,
    type: "file" as const,
  }));

  await h.render(
    graphProps({ nodes, edges: [{ from: nodes[0].id, to: nodes[1].id }] }),
  );

  h.frame();

  await zoom(
    h,
    "дальше",
    40,
  );

  h.frame();
  const radius = h.stats.nodes[0].radius;
  const frameStroke = h.stats.borders[0].h;
  const shaftRatio = h.stats.shaftWidths[0] / radius;

  const folderPosition = labels(h).find((label) => label.textContent === "src")
    ?.style.transform;

  assert.ok(folderPosition);

  h.canvas().dispatchEvent(
    new h.window.WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaY: -1000,
    }),
  );

  h.frame();
  assert.ok(h.stats.nodes[0].radius > radius);
  assert.ok(visibleTexts(h).includes("file.ts"));

  assert.notEqual(
    labels(h).find((label) => label.textContent === "src")?.style.transform,
    folderPosition,
  );

  assert.equal(h.stats.borders[0].h, frameStroke);

  assert.ok(
    Math.abs(h.stats.shaftWidths[0] / h.stats.nodes[0].radius - shaftRatio) <
      1e-6,
  );

  await settle(h);
  h.frame();
  assert.ok(h.stats.borders[0].h < frameStroke);
  assert.ok(h.stats.shaftWidths[0] / h.stats.nodes[0].radius < shaftRatio);
});

it("pans file labels with their frames and hides them when the corner leaves the viewport", async (t) => {
  const h = await createGraphHarness(t);
  const files = ["alpha.test.ts", "contract.test.ts", "third.test.ts"];

  const nodes = files.flatMap((file) =>
    Array.from({ length: 30 }, (_, index) => ({
      id: `${file}:${index}`,
      label: `test-${index}`,
      type: "symbol" as const,
      file: `tests/${file}`,
      repo: "",
    })),
  );

  await h.render(graphProps({ trace: "map", nodes }));
  h.frame();

  await zoom(
    h,
    "дальше",
    40,
  );

  h.frame();

  const file = files[1];

  function position(): { x: number; y: number } {
    assert.ok(visibleTexts(h).includes(file));

    const label = labels(h).find((element) => element.textContent === file);

    const match = label?.style.transform.match(
      /translate\(([-\d.]+)px, ([-\d.]+)px\)/,
    );

    assert.ok(match);

    return { x: Number(match[1]), y: Number(match[2]) };
  }

  const initial = position();
  const start = { x: 900, y: 200 };
  const next = { x: start.x + 40, y: start.y + 20 };
  h.pointer("pointerdown", start);

  h.pointer(
    "pointermove",
    next,
    "window",
  );

  h.frame();

  const shifted = position();
  assert.ok(Math.abs(shifted.x - initial.x - 40) < 0.001);
  assert.ok(Math.abs(shifted.y - initial.y - 20) < 0.001);

  h.pointer(
    "pointerup",
    next,
    "window",
  );

  h.frame();
  assert.deepEqual(position(), shifted);

  h.pointer("pointerdown", next);
  const clippedAt = { x: next.x - shifted.x - 40, y: next.y };

  h.pointer(
    "pointermove",
    clippedAt,
    "window",
  );

  h.frame();

  const clipped = h.stats.nodes.slice(30, 60);
  assert.ok(clipped.some(({ x }) => x < 0));
  assert.ok(clipped.some(({ x }) => x > 0));
  assert.ok(!visibleTexts(h).includes(file));

  h.pointer(
    "pointermove",
    next,
    "window",
  );

  h.frame();
  const restored = position();
  assert.ok(Math.abs(restored.x - shifted.x) < 0.001);
  assert.ok(Math.abs(restored.y - shifted.y) < 0.001);

  h.pointer(
    "pointerup",
    next,
    "window",
  );
});

it("keeps nested frame borders and edge shafts thin during and after zoom", async (t) => {
  const h = await createGraphHarness(t);
  h.setHeight(360);
  await h.render(deepGraph());
  h.frame();

  for (const direction of ["дальше", "ближе"]) {
    await zoom(
      h,
      direction,
      40,
    );

    h.frame();
    checkBorders(h);
    await settle(h);
    h.frame();
    checkBorders(h);
  }
});
