import { Vector3, type OrthographicCamera } from "three";
import type { EdgeLabelSpan } from "../rendering/edge-types";

export function* inRange<T extends { x: number }>(
  sorted: readonly T[],
  min: number,
  max: number,
): Generator<T> {
  let left = 0;
  let right = sorted.length;

  while (left < right) {
    const middle = Math.floor((left + right) / 2);

    if (sorted[middle].x < min) left = middle + 1;

    else right = middle;
  }

  for (let index = left; index < sorted.length; index += 1) {
    const point = sorted[index];

    if (point.x > max) break;

    yield point;
  }
}

export class LabelViewport {
  readonly worldH: number;
  readonly worldW: number;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
  private readonly vector = new Vector3();

  constructor(
    readonly camera: OrthographicCamera,
    readonly width: number,
    readonly height: number,
  ) {
    this.worldH = (camera.top - camera.bottom) / camera.zoom;
    this.worldW = (camera.right - camera.left) / camera.zoom;
    this.left = camera.position.x - this.worldW / 2;
    this.right = camera.position.x + this.worldW / 2;
    this.bottom = camera.position.y - this.worldH / 2;
    this.top = camera.position.y + this.worldH / 2;
  }

  clip(span: EdgeLabelSpan): EdgeLabelSpan | null {
    const dx = span.x2 - span.x1;
    const dy = span.y2 - span.y1;
    let start = 0;
    let end = 1;

    for (const [origin, delta, min, max] of [
      [span.x1, dx, this.left, this.right],
      [span.y1, dy, this.bottom, this.top],
    ]) {
      if (delta === 0) {
        if (origin < min || origin > max) return null;

        continue;
      }

      const near = (min - origin) / delta;
      const far = (max - origin) / delta;
      start = Math.max(start, Math.min(near, far));
      end = Math.min(end, Math.max(near, far));

      if (start >= end) return null;
    }

    return {
      x1: span.x1 + dx * start,
      y1: span.y1 + dy * start,
      x2: span.x1 + dx * end,
      y2: span.y1 + dy * end,
    };
  }

  project(
    point: { x: number; y: number },
    margin = 0,
  ): { x: number; y: number } | null {
    this.vector.set(
      point.x,
      point.y,
      0,
    );

    this.vector.project(this.camera);
    const limit = 1 + margin;

    if (
      Math.abs(this.vector.x) > limit ||
      Math.abs(this.vector.y) > limit ||
      (margin === 0 && Math.abs(this.vector.z) > 1)
    )
      return null;

    return {
      x: (this.vector.x * 0.5 + 0.5) * this.width,
      y: (-this.vector.y * 0.5 + 0.5) * this.height,
    };
  }
}
