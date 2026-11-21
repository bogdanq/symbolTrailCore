import {
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type OrthographicCamera,
  type Scene,
} from "three";

const GRID_PX = 50;
const GRID_LINE_PX = 0.5;
const GRID_Z = -1;

const GRID_VERT = `
  varying vec2 vPos;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPos = world.xy;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const GRID_FRAG = `
  varying vec2 vPos;
  uniform float uGap;
  uniform float uThickness;
  uniform vec3 uColor;
  void main() {
    vec2 cell = fract(vPos / uGap);
    vec2 along = min(cell, 1.0 - cell) * uGap;
    float dist = min(along.x, along.y);
    if (dist > uThickness) discard;
    gl_FragColor = vec4(uColor, 1.0);
  }
`;

export class GraphGrid {
  private readonly grid = this.createGrid();

  constructor(scene: Scene) {
    scene.add(this.grid);
  }

  private createGrid(): Mesh<PlaneGeometry, ShaderMaterial> {
    const geometry = new PlaneGeometry(1, 1);

    const material = new ShaderMaterial({
      uniforms: {
        uGap: { value: 1 },
        uThickness: { value: 0.02 },
        uColor: {
          value: new Vector3(
            229 / 255,
            231 / 255,
            235 / 255,
          ),
        },
      },
      vertexShader: GRID_VERT,
      fragmentShader: GRID_FRAG,
      transparent: true,
      depthWrite: false,
    });

    const mesh = new Mesh(geometry, material);
    mesh.position.z = GRID_Z;
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;

    return mesh;
  }

  sync(camera: OrthographicCamera, height: number): void {
    height = Math.max(height, 1);
    const span = camera.top - camera.bottom;
    const worldPerPx = span / height;
    const worldW = (camera.right - camera.left) / camera.zoom;
    const worldH = span / camera.zoom;
    const screenPx = worldPerPx / camera.zoom;
    const material = this.grid.material;

    if (material instanceof ShaderMaterial) {
      material.uniforms.uGap.value = GRID_PX * worldPerPx;
      material.uniforms.uThickness.value = screenPx * GRID_LINE_PX;
    }

    this.grid.position.x = camera.position.x;
    this.grid.position.y = camera.position.y;

    this.grid.scale.set(
      worldW + GRID_PX * worldPerPx,
      worldH + GRID_PX * worldPerPx,
      1,
    );
  }

  dispose(): void {
    this.grid.removeFromParent();
    this.grid.geometry.dispose();
    this.grid.material.dispose();
  }
}
