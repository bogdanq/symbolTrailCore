import assert from "node:assert/strict";
import type { GraphHarness } from "./harness";

export function labels(h: GraphHarness) {
  return [...h.container.querySelectorAll("div[data-glyph]")].filter(
    (element) => element instanceof h.window.HTMLElement,
  );
}

export function labelStyles(h: GraphHarness) {
  return labels(h).map((element) => element.getAttribute("style"));
}

export function visibleTexts(h: GraphHarness) {
  return labels(h)
    .filter((element) => element.style.display !== "none")
    .map((element) => element.textContent);
}

export async function zoom(
  h: GraphHarness,
  direction: string,
  count = 1,
): Promise<void> {
  const control = h.container.querySelector(
    `button[aria-label='${direction}']`,
  );

  assert.ok(control instanceof h.window.HTMLButtonElement);

  await h.React.act(async () => {
    for (let index = 0; index < count; index += 1) control.click();
  });
}

export async function settle(h: GraphHarness): Promise<void> {
  await h.React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 180));
  });
}

export async function selectedPoint(h: GraphHarness, id: string) {
  await h.update({ selected: id });
  h.frame();

  const point = h.stats.nodes.find((item) => item.color === "2563eb");

  assert.ok(point);

  return point;
}

export function checkBorders(h: GraphHarness): void {
  const { borders, shaftWidths } = h.stats;
  assert.ok(borders.length >= 36);
  assert.ok(shaftWidths.length > 0);

  for (const width of shaftWidths)
    assert.ok(width <= 1.001, `толщина связи во время зума: ${width}px`);

  for (const border of borders)
    assert.ok(border.pixels <= 1.001, `толщина рамки: ${border.pixels}px`);

  for (let index = 0; index < borders.length; index += 1) {
    const border = borders[index];

    for (const other of borders.slice(index + 1)) {
      if (border.w < border.h !== other.w < other.h) continue;

      assert.ok(
        border.x + border.w <= other.x ||
          other.x + other.w <= border.x ||
          border.y + border.h <= other.y ||
          other.y + other.h <= border.y,
        "параллельные границы папок не должны сливаться",
      );
    }
  }
}
