import { OrthographicCamera, Scene, WebGLRenderer } from "three";
import type { LayoutPoint } from "./layout/types";

const RESIZE_MS = 150;
const FRUSTUM = 18;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;
const INITIAL_TRACE_ZOOM = 3;
const TRACE_PADDING = 6;
export const ZOOM_STEP = 1.12;

type ViewportActions = {
  render: () => void;
  resize: () => void;
  ready: () => void;
};

export class GraphViewport {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();

  readonly camera = new OrthographicCamera(
    -FRUSTUM,
    FRUSTUM,
    FRUSTUM,
    -FRUSTUM,
    0.1,
    100,
  );

  private readonly observer: ResizeObserver;
  private frame = 0;
  private targetZoom = 1;
  private resizeTimer = 0;
  private dead = false;
  private needsRender = true;
  private ready = false;

  constructor(
    readonly root: HTMLElement,
    private readonly actions: ViewportActions,
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setClearColor(0xf9fafb, 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.className = "absolute inset-0 h-full w-full";
    root.insertBefore(this.renderer.domElement, root.firstChild);

    this.renderer.domElement.addEventListener(
      "webglcontextrestored",
      this.invalidate,
    );

    this.camera.position.z = 10;
    this.observer = new ResizeObserver(() => this.scheduleResize());
    this.observer.observe(root);
  }

  start(): void {
    this.applySize();
    this.frame = requestAnimationFrame(this.loop);
  }

  invalidate = (): void => {
    this.needsRender = true;
  };

  reset(
    points: readonly LayoutPoint[] = [],
    center?: Pick<LayoutPoint, "x" | "y">,
  ): void {
    const x = center?.x ?? 0;
    const y = center?.y ?? 0;
    this.camera.position.x = x;
    this.camera.position.y = y;
    this.camera.zoom = 1;

    if (points.length > 0) {
      let halfWidth = 0;
      let halfHeight = 0;

      for (const point of points) {
        halfWidth = Math.max(halfWidth, Math.abs(point.x - x) + point.span / 2);

        halfHeight = Math.max(
          halfHeight,
          Math.abs(point.y - y) + point.span / 2,
        );
      }

      const { left, right, top, bottom } = this.camera;

      this.camera.zoom = Math.max(
        MIN_ZOOM,
        Math.min(
          INITIAL_TRACE_ZOOM,
          (right - left) / (halfWidth * 2 + TRACE_PADDING),
          (top - bottom) / (halfHeight * 2 + TRACE_PADDING),
        ),
      );
    }

    this.targetZoom = this.camera.zoom;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  lookAt(x: number, y: number): void {
    this.camera.position.x = x;
    this.camera.position.y = y;
    this.invalidate();
  }

  zoomBy(factor: number): void {
    if (this.dead) return;

    const zoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, this.targetZoom * factor),
    );

    if (zoom === this.targetZoom) return;

    this.targetZoom = zoom;
    this.invalidate();
  }

  worldPerPixel(): number {
    const height = Math.max(this.root.clientHeight, 1);
    const worldH = (this.camera.top - this.camera.bottom) / this.camera.zoom;

    return worldH / height;
  }

  private scheduleResize(): void {
    window.clearTimeout(this.resizeTimer);

    this.resizeTimer = window.setTimeout(() => {
      if (this.dead) {
        return;
      }

      this.applySize();
    }, RESIZE_MS);
  }

  private applySize(): void {
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;

    if (width === 0 || height === 0) {
      return;
    }

    this.renderer.setSize(
      width,
      height,
      false,
    );

    const aspect = width / height;
    this.camera.left = -FRUSTUM * aspect;
    this.camera.right = FRUSTUM * aspect;
    this.camera.top = FRUSTUM;
    this.camera.bottom = -FRUSTUM;
    this.camera.updateProjectionMatrix();
    this.actions.resize();
  }

  pan(dx: number, dy: number): void {
    const width = Math.max(this.root.clientWidth, 1);
    const height = Math.max(this.root.clientHeight, 1);
    const worldW = (this.camera.right - this.camera.left) / this.camera.zoom;
    const worldH = (this.camera.top - this.camera.bottom) / this.camera.zoom;
    this.camera.position.x -= (dx / width) * worldW;
    this.camera.position.y += (dy / height) * worldH;
    this.invalidate();
  }

  stop(): void {
    if (this.dead) return;

    this.dead = true;
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.resizeTimer);
    this.observer.disconnect();

    this.renderer.domElement.removeEventListener(
      "webglcontextrestored",
      this.invalidate,
    );
  }

  dispose(): void {
    this.stop();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private loop = (): void => {
    if (this.dead) return;

    this.frame = requestAnimationFrame(this.loop);

    if (!this.needsRender) return;

    this.needsRender = false;

    if (this.camera.zoom !== this.targetZoom) {
      this.camera.zoom = this.targetZoom;
      this.camera.updateProjectionMatrix();
    }

    this.camera.updateMatrixWorld();
    this.actions.render();
    this.renderer.render(this.scene, this.camera);

    if (
      !this.ready &&
      this.root.clientWidth > 0 &&
      this.root.clientHeight > 0
    ) {
      this.ready = true;
      this.actions.ready();
    }
  };
}
