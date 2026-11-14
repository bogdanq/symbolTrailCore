import assert from "node:assert/strict";
import { it } from "node:test";
import { createGraphHarness, type GraphHarness } from "./harness";
import { graphProps } from "./fixtures";
import { labels, zoom } from "./assertions";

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
