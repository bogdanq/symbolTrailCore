import {
  Color,
  InstancedMesh,
  Matrix4,
  Vector3 as BaseVector3,
  type OrthographicCamera,
  type Scene,
} from "three";

export {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  OrthographicCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
} from "three";

export type RenderedNode = {
  x: number;
  y: number;
  radius: number;
  color: string;
};

type RenderedBorder = {
  x: number;
  y: number;
  w: number;
  h: number;
  pixels: number;
};

export const stats = {
  failStartup: false,
  renders: 0,
  projects: 0,
  visibleNodes: 0,
  meshIds: [] as string[],
  nodeUpdates: 0,
  nodeColors: 0,
  borders: [] as RenderedBorder[],
  nodes: [] as RenderedNode[],
  edgeColors: [] as string[],
  edgeColorUpdates: 0,
  shaftWidths: [] as number[],
};

export class Vector3 extends BaseVector3 {
  override project(camera: OrthographicCamera): this {
    stats.projects += 1;

    return super.project(camera);
  }
}

function collectEdges(mesh: InstancedMesh, unit: number): void {
  const matrix = new Matrix4();
  const color = new Color();

  for (const range of mesh.instanceColor?.updateRanges ?? []) {
    stats.edgeColorUpdates += range.count;
  }

  for (let index = 0; index < mesh.count; index += 1) {
    mesh.getColorAt(index, color);
    stats.edgeColors.push(color.getHexString());

    if (mesh.geometry.type === "PlaneGeometry") {
      mesh.getMatrixAt(index, matrix);

      stats.shaftWidths.push(
        Math.hypot(matrix.elements[4], matrix.elements[5]) / unit,
      );
    }
  }
}

function collectBorders(mesh: InstancedMesh, unit: number): void {
  const matrix = new Matrix4();

  for (let index = 0; index < mesh.count; index += 1) {
    mesh.getMatrixAt(index, matrix);
    const w = matrix.elements[0];
    const h = matrix.elements[5];

    stats.borders.push({
      x: matrix.elements[12] - w / 2,
      y: matrix.elements[13] - h / 2,
      w,
      h,
      pixels: Math.min(w, h) / unit,
    });
  }
}

function collectNodes(
  mesh: InstancedMesh,
  camera: OrthographicCamera,
  size: { width: number; height: number },
): void {
  const matrix = new Matrix4();
  const position = new BaseVector3();
  const scale = new BaseVector3();
  const color = new Color();

  for (let index = 0; index < mesh.count; index += 1) {
    mesh.getMatrixAt(index, matrix);
    position.setFromMatrixPosition(matrix).project(camera);
    scale.setFromMatrixScale(matrix);
    mesh.getColorAt(index, color);

    stats.nodes.push({
      x: (position.x * 0.5 + 0.5) * size.width,
      y: (-position.y * 0.5 + 0.5) * size.height,
      radius:
        (scale.x * size.height * camera.zoom) /
        (camera.top - camera.bottom) /
        2,
      color: color.getHexString(),
    });

    if (Math.abs(position.x) <= 1 && Math.abs(position.y) <= 1)
      stats.visibleNodes += 1;
  }

  stats.nodeUpdates = mesh.instanceMatrix.updateRanges.reduce(
    (sum, range) => sum + range.count,
    0,
  );

  stats.nodeColors =
    mesh.instanceColor?.updateRanges.reduce(
      (sum, range) => sum + range.count,
      0,
    ) ?? 0;
}

// Подменяется только GPU: компоновка, события, камера и подписи настоящие.
export class WebGLRenderer {
  readonly domElement: HTMLCanvasElement;
  private width = 1;
  private height = 1;

  constructor() {
    if (stats.failStartup) throw new Error("WebGL is unavailable");

    this.domElement = document.createElement("canvas");
  }

  setClearColor(): void {}

  setPixelRatio(): void {}

  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  render(scene: Scene, camera: OrthographicCamera): void {
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    stats.renders += 1;
    stats.visibleNodes = 0;
    stats.borders = [];
    stats.nodes = [];
    stats.edgeColors = [];
    stats.edgeColorUpdates = 0;
    stats.shaftWidths = [];

    const meshes = scene.children.filter(
      (child): child is InstancedMesh => child instanceof InstancedMesh,
    );

    stats.meshIds = meshes.map((mesh) => mesh.uuid);
    const unit = (camera.top - camera.bottom) / camera.zoom / this.height;

    for (const mesh of meshes) {
      if (mesh.renderOrder === 0) collectEdges(mesh, unit);

      if (mesh.renderOrder === 2) collectBorders(mesh, unit);

      if (mesh.renderOrder === 1)
        collectNodes(
          mesh,
          camera,
          { width: this.width, height: this.height },
        );

      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceColor?.clearUpdateRanges();
    }
  }

  dispose(): void {}
}
