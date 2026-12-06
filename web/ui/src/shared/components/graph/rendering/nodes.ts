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

      this.dummy.position.set(
        point.x,
        point.y,
        0,
      );

      this.dummy.scale.set(
        point.span,
        point.span,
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

    mesh.computeBoundingSphere();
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
