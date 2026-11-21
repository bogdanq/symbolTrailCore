import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { Color, InstancedMesh, Scene, type BufferAttribute } from "three";
import { GraphEdges, type GraphEdgeStyle } from "../../graph-edges";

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

export function colorBuffer(mesh: InstancedMesh) {
  const attribute = mesh.instanceColor;
  assert.ok(attribute);

  return attribute;
}

export function edgeFixture(t: TestContext) {
  const scene = new Scene();
  const lines = new GraphEdges(scene);
  const idle = new Color("#9ca3af");
  const active = new Color("#0f766e");
  const scales = { count: 0 };

  function style(selected: string | null, unit = 0.01): GraphEdgeStyle {
    return {
      selected,
      unit,
      scale(id) {
        scales.count += 1;

        return id === selected ? 1.28 : 1;
      },
      paint(edge) {
        return edge.from === selected || edge.to === selected ? active : idle;
      },
    };
  }

  t.after(() => lines.dispose());
  lines.setData(points, edges);
  lines.refresh(style(null));

  const meshes = scene.children.filter(
    (child) => child instanceof InstancedMesh,
  );

  assert.equal(meshes.length, 2);

  return { scene, lines, style, scales, meshes, points, edges, active };
}

export function assertUploaded(
  attribute: BufferAttribute,
  mirror: Float32Array,
): void {
  for (const range of attribute.updateRanges) {
    mirror.set(
      attribute.array.slice(range.start, range.start + range.count),
      range.start,
    );
  }

  assert.deepEqual(mirror, attribute.array);
}
