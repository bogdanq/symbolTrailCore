import { placeLabels, type LabelBox } from "../../graph-labels";
import type { LaidOut, LayoutPoint } from "../layout/types";
import type { GraphModel } from "../model";
import type { EdgeAnchor } from "../rendering/edge-types";
import {
  LABEL_PRIORITY,
  visibleLabels,
  type FrameAnchor,
  type LabelMarker,
  type VisibleLabel,
} from "./visible";
import type { LabelViewport } from "./viewport";

const LABEL_HEIGHT = 18;

const LABEL_CLASS =
  "pointer-events-none absolute left-0 top-0 whitespace-nowrap " +
  "rounded px-1.5 text-[13px] leading-[18px]";

const EDGE_CLASS = " bg-white font-mono text-[11px] ring-1 ring-gray-200";

const DEFAULT_CLASS = " bg-gray-50";
const FOCUS_CLASS = " bg-white font-semibold";

const MARKER_CLASS =
  "pointer-events-none absolute left-0 top-0 box-border rounded-full";

const DECL_CLASS =
  " before:mr-1.5 before:font-mono before:font-bold before:text-gray-500 before:content-[attr(data-glyph)]";

export class GraphLabels {
  private points: LayoutPoint[] = [];
  private frames: FrameAnchor[] = [];
  private readonly widths = new Map<string, number>();
  private readonly elements: HTMLDivElement[] = [];
  private readonly labels: HTMLDivElement;
  private readonly selected: HTMLSpanElement;
  private readonly hovered: HTMLSpanElement;

  constructor(private readonly root: HTMLElement) {
    const document = root.ownerDocument;
    this.labels = document.createElement("div");
    this.selected = document.createElement("span");
    this.hovered = document.createElement("span");
    this.selected.className = MARKER_CLASS + " border-2 border-blue-600";
    this.hovered.className = MARKER_CLASS + " border border-slate-600";
    this.selected.dataset.graphMarker = "selected";
    this.hovered.dataset.graphMarker = "hovered";
    this.selected.setAttribute("aria-hidden", "true");
    this.hovered.setAttribute("aria-hidden", "true");
    this.selected.hidden = true;
    this.hovered.hidden = true;
    this.labels.className = "absolute inset-0";

    root.append(
      this.hovered,
      this.selected,
      this.labels,
    );
  }

  setData(laid: LaidOut): void {
    this.widths.clear();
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
    view: LabelViewport;
    edges: readonly EdgeAnchor[];
    preview: ReadonlySet<string> | null;
  }): void {
    const { visible, obstacles, selected, hovered } = visibleLabels({
      ...input,
      points: this.points,
      frames: this.frames,
    });

    const { view } = input;

    this.paintMarker(this.selected, selected);
    this.paintMarker(this.hovered, hovered);

    this.render(
      visible,
      obstacles,
      view.width,
      view.height,
    );
  }

  dispose(): void {
    this.root.replaceChildren();
  }

  private paintMarker(element: HTMLElement, marker: LabelMarker | null): void {
    element.hidden = marker === null;

    if (marker === null) return;

    const { x, y, radius } = marker;

    element.style.width = `${radius * 2}px`;
    element.style.height = element.style.width;
    element.style.transform = `translate(${x - radius}px, ${y - radius}px)`;
  }

  private resizeElements(count: number): void {
    while (this.elements.length > count) this.elements.pop()?.remove();

    while (this.elements.length < count) {
      const element = this.root.ownerDocument.createElement("div");
      this.elements.push(element);
      this.labels.appendChild(element);
    }
  }

  private render(
    visible: readonly VisibleLabel[],
    obstacles: readonly LabelBox[],
    width: number,
    height: number,
  ): void {
    this.resizeElements(visible.length);
    const { elements } = this;

    if (elements.length === 0) return;

    const keys = visible.map((item, index) => {
      const element = elements[index];
      const glyph = item.glyph ?? "";

      const font = item.edge
        ? EDGE_CLASS
        : item.priority <= LABEL_PRIORITY.hovered
          ? FOCUS_CLASS
          : DEFAULT_CLASS;

      const classes = LABEL_CLASS + font + (glyph ? DECL_CLASS : "");
      const key = `${font}\0${glyph}\0${item.text}`;

      if (element.className !== classes) element.className = classes;

      if (element.dataset.glyph !== glyph) element.dataset.glyph = glyph;

      if (element.textContent !== item.text) element.textContent = item.text;

      element.style.color = item.color;
      element.style.overflow = "hidden";
      element.style.textOverflow = "ellipsis";

      element.style.zIndex = item.required
        ? String(LABEL_PRIORITY.edge + 1 - item.priority)
        : "";

      if (!this.widths.has(key)) {
        element.style.display = "";
        element.style.maxWidth = "none";
      }

      return key;
    });

    const positions = placeLabels(
      visible.map((item, index) => {
        const key = keys[index];
        let measured = this.widths.get(key);

        if (measured === undefined) {
          measured = elements[index].offsetWidth;

          if (measured > 0) this.widths.set(key, measured);
        }

        return {
          ...item,
          w: Math.min(measured, item.maxWidth),
          h: LABEL_HEIGHT,
        };
      }),
      obstacles,
      width,
      height,
    );

    for (const [index, position] of positions.entries()) {
      const element = elements[index];
      element.style.display = position === null ? "none" : "";
      element.style.maxWidth = `${visible[index].maxWidth}px`;

      if (position !== null)
        element.style.transform = `translate(${position.x}px, ${position.y}px)`;
    }
  }
}
