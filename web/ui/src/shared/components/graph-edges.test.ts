import assert from "node:assert/strict";
import { it } from "node:test";
import { Color, InstancedMesh, Matrix4, Scene, Vector3 } from "three";
import { GraphEdges } from "./graph-edges";
import {
  assertUploaded,
  colorBuffer,
  edgeFixture,
} from "./graph/tests/edge-fixture";

it("keeps edge buffers while updating endpoints, depth, colors and zoom", (t) => {
  const { scene, lines, style, scales, meshes, points, edges, active } =
    edgeFixture(t);

  const [shafts, heads] = meshes;
  assert.equal(heads.count, edges.length);
  const matrix = new Matrix4();
  heads.getMatrixAt(0, matrix);
  const idleHeadWidth = new Vector3().setFromMatrixScale(matrix).y;
  const idleHeadZ = matrix.elements[14];
  shafts.getMatrixAt(0, matrix);
  const idleShaftWidth = new Vector3().setFromMatrixScale(matrix).y;
  const idleShaftZ = matrix.elements[14];
  heads.getMatrixAt(0, matrix);

  const tip = new Vector3(
    0.5,
    0,
    0,
  ).applyMatrix4(matrix);

  assert.ok(Math.abs(tip.x - 8) < 1e-6);
  assert.ok(Math.abs(tip.y + 0.36) < 1e-6);
  assert.ok(Math.abs(tip.z + 0.08) < 1e-6);
  const other = heads.instanceMatrix.array.slice(16, 32);

  const mirrors = meshes.map((mesh) => ({
    matrix: new Float32Array(mesh.instanceMatrix.array),
    color: new Float32Array(colorBuffer(mesh).array),
  }));

  for (const mesh of meshes) {
    mesh.instanceMatrix.clearUpdateRanges();
    colorBuffer(mesh).clearUpdateRanges();
  }

  scales.count = 0;
  lines.refresh(style("c"), new Set(["c"]));
  assert.equal(scales.count, 2);
  assert.deepEqual(scene.children, meshes);
  assert.deepEqual(heads.instanceMatrix.array.slice(16, 32), other);
  heads.getMatrixAt(0, matrix);

  assert.ok(
    new Vector3().setFromMatrixScale(matrix).y > idleHeadWidth,
    "толщина наконечника должна увеличиваться вместе со связью",
  );

  tip.set(0.5, 0, 0).applyMatrix4(matrix);
  assert.ok(Math.abs(tip.y + 0.36 * 1.28) < 1e-6);
  assert.ok(tip.z > idleHeadZ && tip.z < 0);
  shafts.getMatrixAt(0, matrix);
  assert.ok(new Vector3().setFromMatrixScale(matrix).y > idleShaftWidth);
  assert.ok(matrix.elements[14] > idleShaftZ && matrix.elements[14] < tip.z);
  const color = new Color();
  heads.getColorAt(0, color);
  assert.ok(Math.abs(color.g - active.g) < 1e-6);

  // Оба обновления происходят до загрузки буферов следующего кадра.
  lines.refresh(style("a"), new Set(["a", "c"]));

  for (let index = 0; index < meshes.length; index += 1) {
    const mesh = meshes[index];

    for (const [attribute, mirror] of [
      [mesh.instanceMatrix, mirrors[index].matrix],
      [colorBuffer(mesh), mirrors[index].color],
    ] as const) {
      assertUploaded(attribute, mirror);
    }
  }

  const previous = heads.instanceMatrix.array.slice();

  lines.refresh(style(null), new Set(["a"]));
  heads.getMatrixAt(0, matrix);
  assert.equal(new Vector3().setFromMatrixScale(matrix).y, idleHeadWidth);
  shafts.getMatrixAt(0, matrix);
  assert.equal(new Vector3().setFromMatrixScale(matrix).y, idleShaftWidth);
  lines.setData(points, edges);
  lines.refresh(style("a", 0.03));
  assert.deepEqual(scene.children, meshes);
  assert.notDeepEqual(heads.instanceMatrix.array, previous);
  lines.setData([], []);
  lines.refresh(style(null));
  assert.equal(scene.children.length, 0);
});

it("keeps arrows thin at every zoom and attaches diagonal edges to circles", () => {
  const scene = new Scene();
  const lines = new GraphEdges(scene);
  const radius = 0.36;

  lines.setData(
    [
      { id: "a", x: 0, y: 0, span: radius * 2 },
      { id: "b", x: 4, y: 3, span: radius * 2 },
    ],
    Array.from({ length: 8 }, () => ({ from: "a", to: "b" })),
  );

  try {
    const [shafts, heads] = scene.children.filter(
      (child) => child instanceof InstancedMesh,
    );

    const matrix = new Matrix4();
    const size = new Vector3();

    for (const unit of [0.004, 0.04, 0.4]) {
      lines.refresh({
        unit,
        selected: null,
        scale: () => 1,
        paint: () => new Color("#93c5fd"),
      });

      const offsets = new Set<string>();

      for (let index = 0; index < heads.count; index += 1) {
        shafts.getMatrixAt(index, matrix);
        size.setFromMatrixScale(matrix);
        assert.ok(size.y / unit <= 1.001, `толщина связи: ${size.y / unit}px`);

        const start = new Vector3(
          -0.5,
          0,
          0,
        ).applyMatrix4(matrix);

        assert.ok(Math.abs(Math.hypot(start.x, start.y) - radius) < 1e-6);
        heads.getMatrixAt(index, matrix);
        size.setFromMatrixScale(matrix);

        assert.ok(
          size.x / unit <= 8.001,
          `длина наконечника: ${size.x / unit}px`,
        );

        const tip = new Vector3(
          0.5,
          0,
          0,
        ).applyMatrix4(matrix);

        assert.ok(Math.abs(Math.hypot(tip.x - 4, tip.y - 3) - radius) < 1e-6);
        offsets.add(`${tip.x.toFixed(6)}:${tip.y.toFixed(6)}`);
      }

      assert.equal(offsets.size, heads.count);
    }
  }

  finally {
    lines.dispose();
  }
});
