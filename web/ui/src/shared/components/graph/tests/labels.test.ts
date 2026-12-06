import assert from "node:assert/strict";
import { it } from "node:test";
import { createGraphHarness, type GraphHarness } from "./harness";
import { graphProps } from "./fixtures";
import { labels, visibleTexts, zoom } from "./assertions";

function labelBoxes(h: GraphHarness) {
  return labels(h)
    .filter(
      (element) =>
        element.style.display !== "none" &&
        element.textContent?.startsWith("row-"),
    )
    .map((element) => {
      const match = element.style.transform.match(
        /translate\(([-\d.]+)px, ([-\d.]+)px\)/,
      );

      assert.ok(match);

      return {
        x: Number(match[1]),
        y: Number(match[2]),
        width: element.offsetWidth,
        height: element.offsetHeight,
      };
    });
}

it("avoids label collisions and retains the selected label after zooming out", async (t) => {
  const h = await createGraphHarness(t);

  const nodes = Array.from({ length: 8 }, (_, index) => ({
    id: `row-${index}`,
    label: `row-${index}-a-long-file-name-that-does-not-fit-between-nodes.ts`,
    type: "file" as const,
  }));

  await h.render(
    graphProps({
      nodes,
      edges: Array.from({ length: 7 }, (_, index) => ({
        from: `row-${index}`,
        to: `row-${index + 1}`,
      })),
    }),
  );

  h.frame();
  const boxes = labelBoxes(h);
  assert.ok(boxes.length >= 2);

  for (let index = 0; index < boxes.length; index += 1) {
    const box = boxes[index];
    assert.ok(box.x >= 0 && box.x + box.width <= 1200);
    assert.ok(box.y >= 0 && box.y + box.height <= 1100);

    for (const other of boxes.slice(index + 1)) {
      assert.ok(
        box.x + box.width <= other.x ||
          other.x + other.width <= box.x ||
          box.y + box.height <= other.y ||
          other.y + other.height <= box.y,
        "подписи соседних узлов не должны пересекаться",
      );
    }
  }

  await h.update({ selected: "row-4" });

  await zoom(
    h,
    "дальше",
    8,
  );

  h.frame();

  assert.ok(
    labels(h).some(
      (element) =>
        element.style.display !== "none" &&
        element.textContent === nodes[4].label,
    ),
  );
});

it("keeps a dense neighborhood readable at minimum zoom and exposes its edge details", async (t) => {
  const h = await createGraphHarness(t);

  const nodes = Array.from({ length: 48 }, (_, index) => ({
    id: `row-${index}`,
    label: `row-${index}-a-long-file-name-that-does-not-fit-between-nodes.ts`,
    type: "file" as const,
  }));

  const center = nodes[4];

  const edges = nodes
    .filter(({ id }) => id !== center.id)
    .map(({ id }, index) => ({
      from: index === 1 ? id : center.id,
      to: index === 1 ? center.id : id,
      kind: index === 0 ? ("parent" as const) : ("call" as const),
      site: { name: id, line: index + 1 },
      cycle: index === 1,
    }));

  await h.render(graphProps({ nodes, edges, selected: center.id }));
  h.frame();

  await zoom(
    h,
    "дальше",
    40,
  );

  h.frame();
  assert.deepEqual(visibleTexts(h), [center.label]);
  assert.ok(h.stats.shaftWidths.some((width) => Math.abs(width - 1.6) < 0.01));

  const hub = h.stats.nodes.find(({ color }) => color === "2563eb");

  assert.ok(hub);
  h.hover(hub);
  h.frame();
  const texts = visibleTexts(h);

  for (const { label } of nodes) assert.ok(texts.includes(label), label);

  assert.ok(texts.includes("call · row-1():2 · цикл"));

  const button = [...h.container.querySelectorAll("button")].find(
    (element) => element.textContent === "Связи 47",
  );

  assert.ok(button);

  await h.React.act(async () => button.click());

  const popup = h.window.document.querySelector('[role="dialog"]');
  assert.ok(popup);

  assert.match(
    popup.querySelector('[aria-label="входящие"]')?.textContent ?? "",
    /call · row-1\(\):2 · цикл/,
  );

  assert.equal(
    popup.querySelectorAll('[aria-label="исходящие"] li').length,
    45,
  );

  assert.equal(
    popup.querySelectorAll('[aria-label="вложенность"] li').length,
    1,
  );
});

it("keeps the hovered label beside a selected label at the viewport edge", async (t) => {
  const h = await createGraphHarness(t);

  const nodes = ["selected", "hovered"].map((id, depth) => ({
    id,
    label: `${id}-with-a-long-name-to-test-collisions`,
    type: "symbol" as const,
    file: "code.ts",
    depth,
  }));

  await h.render(graphProps({ nodes, selected: "selected" }));
  h.frame();

  await zoom(
    h,
    "дальше",
    40,
  );

  function panTo(y: number): void {
    const start = { x: 400, y: 200 };
    const end = { x: start.x, y: start.y + y - h.stats.nodes[1].y };
    h.pointer("pointerdown", start);

    h.pointer(
      "pointermove",
      end,
      "window",
    );

    h.pointer(
      "pointerup",
      end,
      "window",
    );

    h.frame();
  }

  h.frame();
  panTo(2);
  h.hover(h.stats.nodes[1]);
  h.frame();

  for (const { label } of nodes)
    assert.ok(visibleTexts(h).includes(label), label);

  panTo(-h.stats.nodes[1].radius / 2);
  const clipped = h.stats.nodes[1];
  assert.ok(clipped.y < 0);
  h.hover({ x: clipped.x, y: clipped.radius / 4 });
  h.frame();
  assert.equal(h.canvas().style.cursor, "pointer");
  assert.ok(visibleTexts(h).includes(nodes[1].label));
});

it("keeps a folder label anchored while dragging at minimum zoom", async (t) => {
  const h = await createGraphHarness(t);

  const nodes = Array.from({ length: 8 }, (_, index) => ({
    id: `src/feature/file-${index}.ts`,
    label: `file-${index}.ts`,
    type: "file" as const,
  }));

  await h.render(graphProps({ layout: "folders", nodes }));
  h.frame();

  await zoom(
    h,
    "дальше",
    40,
  );

  h.frame();

  const label = labels(h).find((element) => element.textContent === "src");

  assert.ok(label);
  assert.notEqual(label.style.display, "none");

  const position = label.style.transform.match(
    /translate\(([-\d.]+)px, ([-\d.]+)px\)/,
  );

  assert.ok(position);
  const labelX = Number(position[1]);
  const labelY = Number(position[2]);
  const height = h.container.clientHeight;
  const start = { x: 400, y: 50 };

  function drag(dy: number, dx = 0): void {
    h.pointer(
      "pointermove",
      { x: start.x + dx, y: start.y + dy },
      "window",
    );

    h.frame();
  }

  h.pointer("pointerdown", start);

  drag(0, 40);

  const shifted = labels(h).find((element) => element.textContent === "src");

  const shiftedX = shifted?.style.transform.match(/translate\(([-\d.]+)px,/);
  assert.ok(shiftedX);
  assert.ok(Math.abs(Number(shiftedX[1]) - labelX - 40) < 0.001);

  drag(0, -labelX - 20);
  assert.ok(!visibleTexts(h).includes("src"), "подпись ушла за левый край");

  drag(height - 10 - labelY);
  assert.ok(!visibleTexts(h).includes("src"), "подпись не помещается у края");

  drag(height + 10 - labelY);
  assert.ok(!visibleTexts(h).includes("src"), "рамка ушла за край канваса");

  drag(0);
  assert.ok(visibleTexts(h).includes("src"));

  h.pointer(
    "pointerup",
    start,
    "window",
  );
});
