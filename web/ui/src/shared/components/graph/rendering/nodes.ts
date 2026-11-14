import {
  CircleGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  type Scene,
} from "three";
import type { LayoutPoint } from "../layout/types";
import type { GraphAppearance } from "./appearance";
import { disposeInstance } from "./resources";

const NODE_ORDER = 1;
const NODE_SEGMENTS = 48;
const NODE_BOUND_PADDING = 2;

export class GraphNodes {
  mesh: InstancedMesh | null = null;
  private meshCapacity = 0;
  private placed: readonly LayoutPoint[] = [];
  private pointIndex = new Map<string, number>();
  private readonly dummy = new Object3D();

  constructor(
    private readonly scene: Scene,
    private readonly appearance: GraphAppearance,
  ) {}

  setData(points: readonly LayoutPoint[]): void {
    this.placed = points;
    this.pointIndex = new Map(points.map((point, index) => [point.id, index]));
    this.setCount(points.length);
    this.writeMatrices();
  }

  private indexes(changed?: ReadonlySet<string>): Iterable<number> {
    if (changed === undefined) return this.placed.keys();

    return [...changed].flatMap((id) => {
      const index = this.pointIndex.get(id);

      return index === undefined ? [] : [index];
    });
  }

  private updateBounds(mesh: InstancedMesh): void {
    mesh.count = this.placed.length;
    mesh.computeBoundingSphere();

    if (mesh.boundingSphere) {
      // Запас покрывает увеличение и подъём выбранного узла без нового обхода.
      const span = this.placed.reduce(
        (max, point) => Math.max(max, point.span),
        0,
      );

      mesh.boundingSphere.radius += span * NODE_BOUND_PADDING;
    }
  }

  setCount(count: number): void {
    if (this.mesh !== null && this.meshCapacity === count) {
      this.mesh.count = count;
      this.mesh.renderOrder = NODE_ORDER;

      return;
    }

    this.dispose();

    if (count === 0) {
      return;
    }

    const geometry = new CircleGeometry(0.5, NODE_SEGMENTS);
    const material = new MeshBasicMaterial({ color: 0xffffff });

    const mesh = new InstancedMesh(
      geometry,
      material,
      count,
    );

    mesh.count = count;
    mesh.renderOrder = NODE_ORDER;
    this.scene.add(mesh);
    this.mesh = mesh;
    this.meshCapacity = count;
  }

  writeMatrices(): void {
    const mesh = this.mesh;

    if (mesh === null) {
      return;
    }

    for (let index = 0; index < this.placed.length; index += 1) {
      const point = this.placed[index];

      if (point === undefined) {
        continue;
      }

      const scale = point.span * this.appearance.nodeScale(point.id);

      this.dummy.position.set(
        point.x,
        point.y,
        this.appearance.nodeZ(point.id),
      );

      this.dummy.scale.set(
        scale,
        scale,
        1,
      );

      this.dummy.rotation.set(
        0,
        0,
        0,
      );

      this.dummy.updateMatrix();
      mesh.setMatrixAt(index, this.dummy.matrix);
      mesh.setColorAt(index, this.appearance.nodeColor(point.id));
    }

    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, this.placed.length * 16);
    mesh.instanceMatrix.needsUpdate = true;

    if (mesh.instanceColor) {
      mesh.instanceColor.clearUpdateRanges();
      mesh.instanceColor.addUpdateRange(0, this.placed.length * 3);
      mesh.instanceColor.needsUpdate = true;
    }

    this.updateBounds(mesh);
  }

  recolor(changed?: ReadonlySet<string>): void {
    const mesh = this.mesh;

    if (mesh === null) {
      return;
    }

    const indexes = this.indexes(changed);

    for (const index of indexes) {
      const point = this.placed[index];

      if (point === undefined) {
        continue;
      }

      mesh.setColorAt(index, this.appearance.nodeColor(point.id));

      if (changed !== undefined)
        mesh.instanceColor?.addUpdateRange(index * 3, 3);
    }

    if (mesh.instanceColor) {
      if (changed === undefined) {
        mesh.instanceColor.clearUpdateRanges();
        mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
      }

      mesh.instanceColor.needsUpdate = true;
    }
  }

  paintScale(changed?: ReadonlySet<string>): void {
    const mesh = this.mesh;
    const array = mesh?.instanceMatrix.array;

    if (mesh === null || !(array instanceof Float32Array)) {
      return;
    }

    const indexes = this.indexes(changed);

    for (const index of indexes) {
      const point = this.placed[index];

      if (point === undefined) {
        continue;
      }

      const scale = point.span * this.appearance.nodeScale(point.id);
      const offset = index * 16;
      array[offset] = scale;
      array[offset + 5] = scale;
      array[offset + 10] = 1;
      array[offset + 14] = this.appearance.nodeZ(point.id);

      if (changed !== undefined) mesh.instanceMatrix.addUpdateRange(offset, 16);
    }

    if (changed === undefined) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
    }

    mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    const mesh = this.mesh;

    if (mesh === null) {
      return;
    }

    disposeInstance(mesh);
    this.mesh = null;
    this.meshCapacity = 0;
  }
}
