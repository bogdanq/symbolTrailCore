import {
  DynamicDrawUsage,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  type Color,
  type Scene,
} from "three";
import type { LayoutFrame } from "../layout/types";
import type { HomeBox } from "../home";
import { FRAME_GAP } from "../layout/packing";
import { disposeInstance, srgb } from "./resources";

const FRAME_ORDER = 2;
const FOLDER_FRAME_Z = 0.85;
const FILE_FRAME_Z = 0.95;
const FRAME_STROKE_PX = 1;
const FRAME_STROKE_SHARE = 0.06;

export class GraphFrames {
  private frameLines: InstancedMesh | null = null;
  private frameUnit = NaN;
  private frames: readonly LayoutFrame[] = [];
  private mark: HomeBox | null = null;
  private readonly dummy = new Object3D();

  private readonly fileInk = srgb(
    96,
    165,
    250,
  );

  private readonly folderInk = srgb(
    29,
    78,
    216,
  );

  private readonly homeInk = srgb(
    37,
    99,
    235,
  );

  constructor(private readonly scene: Scene) {}

  dispose(): void {
    if (this.frameLines === null) {
      return;
    }

    disposeInstance(this.frameLines);
    this.frameLines = null;
  }

  private paintFrame(
    mesh: InstancedMesh,
    index: number,
    box: { x: number; y: number; w: number; h: number },
    stroke: number,
    z: number,
    ink: Color,
  ): number {
    const left = box.x - box.w / 2;
    const right = box.x + box.w / 2;
    const bottom = box.y - box.h / 2;
    const top = box.y + box.h / 2;

    const sides = [
      { x: box.x, y: top, w: box.w, h: stroke },
      { x: box.x, y: bottom, w: box.w, h: stroke },
      { x: left, y: box.y, w: stroke, h: box.h },
      { x: right, y: box.y, w: stroke, h: box.h },
    ];

    for (const side of sides) {
      this.dummy.position.set(
        side.x,
        side.y,
        z,
      );

      this.dummy.scale.set(
        Math.max(side.w, stroke),
        side.h,
        1,
      );

      this.dummy.rotation.set(
        0,
        0,
        0,
      );

      this.dummy.updateMatrix();
      mesh.setMatrixAt(index, this.dummy.matrix);
      mesh.setColorAt(index, ink);
      index += 1;
    }

    return index;
  }

  setData(frames: readonly LayoutFrame[], mark: HomeBox | null): void {
    this.dispose();
    this.frames = frames;
    this.mark = mark;
    const count = this.frames.length + (mark === null ? 0 : 1);

    if (count === 0) {
      return;
    }

    const geometry = new PlaneGeometry(1, 1);
    const material = new MeshBasicMaterial({ color: 0xffffff });

    const mesh = new InstancedMesh(
      geometry,
      material,
      count * 4,
    );

    mesh.count = count * 4;
    mesh.renderOrder = FRAME_ORDER;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.scene.add(mesh);
    this.frameLines = mesh;
    this.frameUnit = Number.NaN;
  }

  sync(unit: number): void {
    const mesh = this.frameLines;

    if (mesh === null) return;

    if (unit === this.frameUnit) return;

    this.frameUnit = unit;
    const mark = this.mark;
    const hairline = Math.min(unit * FRAME_STROKE_PX, FRAME_GAP / 2);

    let index = 0;

    for (const frame of this.frames) {
      const z = frame.kind === "file" ? FILE_FRAME_Z : FOLDER_FRAME_Z;
      const ink = frame.kind === "file" ? this.fileInk : this.folderInk;

      const stroke = Math.min(
        hairline,
        Math.min(frame.w, frame.h) * FRAME_STROKE_SHARE,
      );

      index = this.paintFrame(
        mesh,
        index,
        frame,
        stroke,
        z,
        ink,
      );
    }

    if (mark !== null) {
      index = this.paintFrame(
        mesh,
        index,
        { x: mark.x, y: mark.y, w: mark.w, h: mark.h },
        Math.max(hairline * 2, unit * 3),
        1.6,
        this.homeInk,
      );
    }

    mesh.instanceMatrix.needsUpdate = true;

    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }

    mesh.computeBoundingSphere();
  }
}
