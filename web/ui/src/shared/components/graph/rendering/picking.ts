import {
  Raycaster,
  Vector2,
  type InstancedMesh,
  type Intersection,
  type OrthographicCamera,
  type Scene,
} from "three";
import type { LayoutPoint } from "../layout/types";

function isInstanceHit(
  hit: Intersection,
): hit is Intersection & { instanceId: number } {
  return typeof hit.instanceId === "number";
}

export class GraphPicker {
  private readonly pointer = new Vector2();
  private readonly raycaster = new Raycaster();

  constructor(
    private readonly camera: OrthographicCamera,
    private readonly scene: Scene,
    private readonly canvas: HTMLCanvasElement,
  ) {}

  pick(
    event: PointerEvent,
    mesh: InstancedMesh | null,
    points: readonly LayoutPoint[],
  ): string | null {
    const rect = this.canvas.getBoundingClientRect();

    if (rect.width === 0 || rect.height === 0 || mesh === null) {
      return null;
    }

    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.scene.updateMatrixWorld(true);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(mesh);
    const hit = hits[0];

    if (hit === undefined || !isInstanceHit(hit)) {
      return null;
    }

    return points[hit.instanceId]?.id ?? null;
  }
}
