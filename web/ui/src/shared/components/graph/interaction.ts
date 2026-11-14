import { ZOOM_STEP } from "./viewport";

const CLICK_PX = 3;

type InteractionActions = {
  hover: (id: string | null) => void;
  pick: (event: PointerEvent) => string | null;
  pan: (dx: number, dy: number) => void;
  select: (id: string) => void;
  zoom: (factor: number) => void;
};

function isButtonTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("button") !== null;
}

export class GraphInteraction {
  private dragging = false;
  private moved = false;
  private pendingX = 0;
  private pendingY = 0;
  private lastX = 0;
  private lastY = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly actions: InteractionActions,
  ) {
    root.addEventListener("pointerdown", this.onPointerDown);
    root.addEventListener("pointermove", this.onPointerMove);
    root.addEventListener("pointerleave", this.onPointerLeave);

    root.addEventListener(
      "wheel",
      this.onWheel,
      { passive: false },
    );

    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointermove", this.onDragMove);
  }

  dispose(): void {
    this.root.removeEventListener("pointerdown", this.onPointerDown);
    this.root.removeEventListener("pointermove", this.onPointerMove);
    this.root.removeEventListener("pointerleave", this.onPointerLeave);
    this.root.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointermove", this.onDragMove);
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || isButtonTarget(event.target)) {
      return;
    }

    this.dragging = true;
    this.moved = false;
    this.pendingX = 0;
    this.pendingY = 0;
    this.lastX = event.clientX;
    this.lastY = event.clientY;
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (this.dragging || event.pointerType === "touch") return;

    this.actions.hover(
      isButtonTarget(event.target) ? null : this.actions.pick(event),
    );
  };

  private onPointerLeave = (): void => {
    this.actions.hover(null);
  };

  private onDragMove = (event: PointerEvent): void => {
    if (!this.dragging) {
      return;
    }

    const dx = event.clientX - this.lastX;
    const dy = event.clientY - this.lastY;
    this.lastX = event.clientX;
    this.lastY = event.clientY;

    if (!this.moved) {
      this.pendingX += dx;
      this.pendingY += dy;

      if (
        Math.abs(this.pendingX) <= CLICK_PX &&
        Math.abs(this.pendingY) <= CLICK_PX
      ) {
        return;
      }

      this.moved = true;
      this.actions.hover(null);
      this.actions.pan(this.pendingX, this.pendingY);

      return;
    }

    this.actions.pan(dx, dy);
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (!this.dragging) {
      return;
    }

    this.dragging = false;

    if (this.moved) {
      return;
    }

    const id = this.actions.pick(event);

    if (id === null) {
      return;
    }

    this.actions.select(id);
  };

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const factor = event.deltaY > 0 ? 1 / ZOOM_STEP : ZOOM_STEP;
    this.actions.zoom(factor);
  };
}
