import assert from "node:assert/strict";
import { it } from "node:test";
import { Color, InstancedMesh, Scene } from "three";
import { GraphEdges } from "../../graph-edges";

it("omits missing endpoints and can replace empty edge data with a valid graph", (t) => {
  const scene = new Scene();
  const lines = new GraphEdges(scene);
  t.after(() => lines.dispose());

  const points = [
    { id: "a", x: 0, y: 0, span: 1 },
    { id: "b", x: 4, y: 3, span: 1 },
  ];

  const style = {
    unit: 0.01,
    selected: null,
    scale: () => 1,
    paint: () => new Color("#93c5fd"),
  };

  lines.setData(points, [
    { from: "missing", to: "a" },
    { from: "a", to: "missing" },
  ]);

  lines.refresh(style);
  assert.equal(scene.children.length, 0);

  lines.setData(points, [
    { from: "a", to: "b" },
    { from: "missing", to: "b" },
  ]);

  lines.refresh(style);

  const meshes = scene.children.filter(
    (child) => child instanceof InstancedMesh,
  );

  assert.equal(meshes.length, 2);
  assert.ok(meshes.every((mesh) => mesh.count === 1));
  lines.setData([], []);
  lines.refresh(style);
  assert.equal(scene.children.length, 0);
});
