import assert from "node:assert/strict";
import { it } from "node:test";
import {
  Color,
  InstancedMesh,
  Matrix4,
  OrthographicCamera,
  Scene,
} from "three";
import { GraphEdges } from "../../graph-edges";
import { LabelViewport } from "../labels/viewport";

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

it("keeps highlighted shafts and arrowheads under the vertices", (t) => {
  const scene = new Scene();
  const lines = new GraphEdges(scene);
  t.after(() => lines.dispose());

  lines.setData(
    [
      { id: "a", x: 0, y: 0, span: 1 },
      { id: "res", x: 4, y: 0, span: 1 },
      { id: "f", x: 8, y: 0, span: 1 },
    ],
    [
      { from: "res", to: "a", kind: "call" },
      { from: "res", to: "f", kind: "parent" },
    ],
  );

  lines.refresh({
    unit: 0.01,
    selected: "res",
    scale: () => 1,
    paint: () => new Color(),
  });

  const [shafts, heads] = scene.children;
  assert.ok(shafts instanceof InstancedMesh && heads instanceof InstancedMesh);
  const matrix = new Matrix4();
  heads.getMatrixAt(0, matrix);
  assert.ok(matrix.elements[0] < 0);
  assert.ok(matrix.elements[14] < 0);
  heads.getMatrixAt(1, matrix);
  assert.equal(matrix.elements[0], 0);
  shafts.getMatrixAt(0, matrix);
  assert.ok(matrix.elements[14] < 0);

  const dashes: { left: number; right: number }[] = [];

  for (let index = 1; index < shafts.count; index += 1) {
    shafts.getMatrixAt(index, matrix);
    assert.ok(matrix.elements[14] < 0);
    const half = Math.abs(matrix.elements[0]) / 2;
    const x = matrix.elements[12];

    if (half > 0) dashes.push({ left: x - half, right: x + half });
  }

  assert.ok(dashes.length > 1);

  assert.ok(
    dashes.every(
      (dash, index) => index === 0 || dash.left > dashes[index - 1].right,
    ),
  );
});

it("anchors labels to the visible span when the whole edge midpoint is offscreen", (t) => {
  const lines = new GraphEdges(new Scene());
  t.after(() => lines.dispose());

  lines.setData(
    [
      { id: "far", x: 30, y: 0, span: 1 },
      { id: "near", x: 0, y: 0, span: 1 },
      { id: "other", x: 0, y: 30, span: 1 },
      { id: "outside", x: 30, y: 30, span: 1 },
    ],
    [
      { from: "outside", to: "other", kind: "ref" },
      { from: "far", to: "near", kind: "call" },
    ],
  );

  const camera = new OrthographicCamera(
    -3,
    3,
    3,
    -3,
  );

  const view = new LabelViewport(
    camera,
    600,
    600,
  );

  const anchors = lines.labelAnchors(
    {
      unit: 0.01,
      selected: "near",
      scale: () => 1,
      paint: () => new Color(),
      raised: () => true,
    },
    new Set(["outside", "far"]),
    view,
  );

  assert.equal(anchors.length, 1);
  const [anchor] = anchors;
  assert.equal(anchor.text, "call");
  assert.ok(Math.abs(anchor.x1 - view.right) < 1e-8);
  assert.ok(anchor.x2 > 0 && anchor.x2 < view.right);
});
