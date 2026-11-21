import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedMesh,
  MeshBasicMaterial,
  type Scene,
} from "three";
import type { EdgeBox, EdgeMesh } from "./edge-types";

export function arrowGeometry(): BufferGeometry {
  const geometry = new BufferGeometry();

  geometry.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([0.5, 0, 0, -0.5, -0.32, 0, -0.5, 0.32, 0]),
      3,
    ),
  );

  return geometry;
}

export function createEdgeMesh(
  scene: Scene,
  geometry: BufferGeometry,
  count: number,
): EdgeMesh | null {
  if (count === 0) {
    geometry.dispose();

    return null;
  }

  const mesh = new InstancedMesh(
    geometry,
    new MeshBasicMaterial({
      color: 0xffffff,
      side: DoubleSide,
    }),
    count,
  );

  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.setColorAt(0, new Color());
  mesh.instanceColor?.setUsage(DynamicDrawUsage);
  // Глубина каждого экземпляра сохраняет слои рамок и поднятых связей.
  // Общая сфера не нужна: рёбра не участвуют в выборе мышью.
  mesh.frustumCulled = false;
  scene.add(mesh);

  return mesh;
}

export function writeEdgeMatrix(
  mesh: EdgeMesh | null,
  index: number,
  box: EdgeBox,
  all: boolean,
): void {
  if (mesh === null) return;

  const array = mesh.instanceMatrix.array;
  const offset = index * 16;
  const cos = Math.cos(box.angle);
  const sin = Math.sin(box.angle);
  array[offset] = cos * box.w;
  array[offset + 1] = sin * box.w;
  array[offset + 4] = -sin * box.h;
  array[offset + 5] = cos * box.h;
  array[offset + 12] = box.x;
  array[offset + 13] = box.y;
  array[offset + 14] = box.z;

  if (!all) mesh.instanceMatrix.addUpdateRange(offset, 16);
}
