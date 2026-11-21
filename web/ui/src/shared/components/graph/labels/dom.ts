import type { OrthographicCamera } from "three";
import { placeLabels, type LabelBox } from "../../graph-labels";
import type { LaidOut, LayoutPoint } from "../layout/types";
import type { GraphModel } from "../model";
import type { GraphAppearance } from "../rendering/appearance";
import { visibleLabels, type FrameAnchor, type VisibleLabel } from "./visible";
import { LabelViewport } from "./viewport";

const LABEL_HEIGHT = 18;

const LABEL_CLASS =
  "pointer-events-none absolute left-0 top-0 whitespace-nowrap text-[13px] leading-[18px]";

export class GraphLabels {
  private points: LayoutPoint[] = [];
  private frames: FrameAnchor[] = [];

  constructor(private readonly root: HTMLElement) {}

  setData(laid: LaidOut): void {
    this.points = [...laid.points].sort((a, b) => a.x - b.x);

    this.frames = laid.frames
      .map((frame) => ({
        x: frame.x - frame.w / 2,
        y: frame.y + frame.h / 2,
        frame,
      }))
      .sort((a, b) => a.x - b.x);
  }

  sync(input: {
    model: GraphModel;
    appearance: GraphAppearance;
    camera: OrthographicCamera;
    width: number;
    height: number;
  }): void {
    const { model, appearance, camera, width, height } = input;

    const { visible, obstacles } = visibleLabels({
      points: this.points,
      frames: this.frames,
      model,
      appearance,
      view: new LabelViewport(
        camera,
        width,
        height,
      ),
    });

    this.render(
      visible,
      obstacles,
      width,
      height,
    );
  }

  dispose(): void {
    this.root.replaceChildren();
  }

  private elements(count: number): HTMLElement[] {
    while (this.root.childElementCount > count)
      this.root.lastElementChild?.remove();

    const elements: HTMLElement[] = [];

    for (let index = 0; index < count; index += 1) {
      const child = this.root.children.item(index);

      const element =
        child instanceof HTMLElement ? child : document.createElement("div");

      element.className = LABEL_CLASS;

      if (child !== element) {
        if (child === null) this.root.appendChild(element);

        else child.replaceWith(element);
      }

      elements.push(element);
    }

    return elements;
  }

  private render(
    visible: readonly VisibleLabel[],
    obstacles: readonly LabelBox[],
    width: number,
    height: number,
  ): void {
    const elements = this.elements(visible.length);

    for (const [index, item] of visible.entries()) {
      const element = elements[index];

      if (element.textContent !== item.text) element.textContent = item.text;

      element.style.color = item.color;
      element.style.display = "";
      element.style.maxWidth = `${item.maxWidth}px`;
      element.style.overflow = "hidden";
      element.style.textOverflow = "ellipsis";
    }

    const positions = placeLabels(
      visible.map((item, index) => ({
        ...item,
        w: Math.min(elements[index].offsetWidth, item.maxWidth),
        h: LABEL_HEIGHT,
      })),
      obstacles,
      width,
      height,
    );

    for (const [index, position] of positions.entries()) {
      const element = elements[index];
      element.style.display = position === null ? "none" : "";

      if (position !== null)
        element.style.transform = `translate(${position.x}px, ${position.y}px)`;
    }
  }
}
