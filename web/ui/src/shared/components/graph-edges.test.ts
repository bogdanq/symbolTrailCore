import assert from "node:assert/strict";
import { it } from "node:test";
import { Color, InstancedMesh, Matrix4, Scene, Vector3 } from "three";
import { GraphEdges, type GraphEdgeStyle } from "./graph-edges";

it("keeps edge buffers while updating endpoints, depth, colors and zoom", () => {
  const scene = new Scene();
  const lines = new GraphEdges(scene);
  const idle = new Color("#9ca3af");
  const active = new Color("#0f766e");
  let scales = 0;

  const points = [
    { id: "a", x: 0, y: 0, span: 0.72 },
    { id: "b", x: 4, y: 0, span: 0.72 },
    { id: "c", x: 8, y: 0, span: 0.72 },
    { id: "d", x: 12, y: 0, span: 0.72 },
    { id: "off", x: 0, y: 6, span: 0.72 },
  ];

  const edges = [
    { from: "a", to: "c" },
    { from: "b", to: "d" },
    { from: "a", to: "off" },
    { from: "d", to: "d" },
  ];

  function style(selected: string | null, unit = 0.01): GraphEdgeStyle {
    return {
      selected,
      unit,
      scale(id) {
        scales += 1;

        return id === selected ? 1.28 : 1;
      },
      paint(edge) {
        return edge.from === selected || edge.to === selected ? active : idle;
      },
    };
  }

  try {
    lines.setData(points, edges);
    lines.refresh(style(null));

    const meshes = scene.children.filter(
      (child) => child instanceof InstancedMesh,
    );

    assert.equal(meshes.length, 2);
    const [shafts, heads] = meshes;
    assert.equal(heads.count, edges.length);
    const matrix = new Matrix4();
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
      color: new Float32Array(mesh.instanceColor!.array),
    }));

    for (const mesh of meshes) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceColor!.clearUpdateRanges();
    }

    scales = 0;
    lines.refresh(style("c"), new Set(["c"]));
    assert.equal(scales, 2);
    assert.deepEqual(scene.children, meshes);
    assert.deepEqual(heads.instanceMatrix.array.slice(16, 32), other);
    heads.getMatrixAt(0, matrix);
    tip.set(0.5, 0, 0).applyMatrix4(matrix);
    assert.ok(Math.abs(tip.y + 0.36 * 1.28) < 1e-6);
    assert.ok(Math.abs(tip.z - 1.3) < 1e-6);
    shafts.getMatrixAt(0, matrix);
    assert.ok(Math.abs(matrix.elements[14] - 1.15) < 1e-6);
    const color = new Color();
    heads.getColorAt(0, color);
    assert.ok(Math.abs(color.g - active.g) < 1e-6);

    // Оба обновления происходят до загрузки буферов следующего кадра.
    lines.refresh(style("a"), new Set(["a", "c"]));

    for (let index = 0; index < meshes.length; index += 1) {
      const mesh = meshes[index];

      for (const [attribute, mirror] of [
        [mesh.instanceMatrix, mirrors[index].matrix],
        [mesh.instanceColor!, mirrors[index].color],
      ] as const) {
        for (const range of attribute.updateRanges) {
          mirror.set(
            attribute.array.slice(range.start, range.start + range.count),
            range.start,
          );
        }

        assert.deepEqual(mirror, attribute.array);
      }
    }

    const previous = heads.instanceMatrix.array.slice();
    lines.setData(points, edges);
    lines.refresh(style("a", 0.03));
    assert.deepEqual(scene.children, meshes);
    assert.notDeepEqual(heads.instanceMatrix.array, previous);
    lines.setData([], []);
    lines.refresh(style(null));
    assert.equal(scene.children.length, 0);
  }

  finally {
    lines.dispose();
  }
});
