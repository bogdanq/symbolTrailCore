import type { LaidOut } from "./layout/types";
import type { GraphHome, SceneData } from "./types";
import { layoutGraph } from "./layout/graph";
import { layoutHeat } from "./layout/heat";
import { GraphEdges } from "../graph-edges";
import { GraphModel } from "./model";
import { GraphAppearance } from "./rendering/appearance";
import { GraphFrames } from "./rendering/frames";
import { GraphGrid } from "./rendering/grid";
import { GraphNodes } from "./rendering/nodes";
import { GraphPicker } from "./rendering/picking";
import { GraphLabels } from "./labels/dom";
import { GraphInteraction } from "./interaction";
import { GraphViewport } from "./viewport";
import { SceneChanges } from "./changes";
import { folderBox } from "./home";

export class CanvasEngine {
  private readonly model = new GraphModel();
  private readonly appearance = new GraphAppearance(this.model);
  private readonly changes = new SceneChanges();
  private readonly view: GraphViewport;
  private readonly nodes: GraphNodes;
  private readonly lines: GraphEdges;
  private readonly frames: GraphFrames;
  private readonly grid: GraphGrid;
  private readonly labels: GraphLabels;
  private readonly picker: GraphPicker;
  private readonly interaction: GraphInteraction;
  private laid: LaidOut = { points: [], frames: [] };
  private home: GraphHome | null = null;
  private dead = false;

  constructor(
    root: HTMLElement,
    labels: HTMLElement,
    private readonly onSelect: (id: string) => void,
  ) {
    this.view = new GraphViewport(root, {
      render: () => this.render(),
      resize: () => {
        this.writeLines();
        this.writeFrames();
      },
      zoom: () => this.writeLines(),
    });

    const { scene, camera, renderer } = this.view;
    this.nodes = new GraphNodes(scene, this.appearance);
    this.lines = new GraphEdges(scene);
    this.frames = new GraphFrames(scene);
    this.grid = new GraphGrid(scene);
    this.labels = new GraphLabels(labels);

    this.picker = new GraphPicker(
      camera,
      scene,
      renderer.domElement,
    );

    this.interaction = new GraphInteraction(root, {
      pick: (event) =>
        this.picker.pick(
          event,
          this.nodes.mesh,
          this.laid.points,
        ),
      hover: (id) => this.setHovered(id),
      pan: (dx, dy) => this.view.pan(dx, dy),
      select: onSelect,
      zoom: (factor) => this.zoomBy(factor),
    });

    this.view.start();
  }

  setData(data: SceneData): void {
    const previous = this.model.data;

    const same =
      data.layout === previous.layout &&
      (data.layout === "heat"
        ? data.heat === previous.heat
        : data.nodes === previous.nodes && data.edges === previous.edges);

    if (same) return;

    const changed = this.changes.update(data);
    this.view.invalidate();
    this.model.setData(data);

    if (changed.ids) this.setHovered(null);

    if (changed.ids || changed.spans) {
      this.writeLayout(changed.ids);

      return;
    }

    if (changed.edges) {
      this.nodes.recolor();
      this.nodes.paintScale();
      this.writeLines();
    }

    if (changed.heat) this.nodes.recolor();
  }

  setSelected(id: string | null): void {
    if (this.model.selected === id) return;

    const previous = this.model.active;
    const changed = this.model.affected();
    this.model.selected = id;
    this.refreshHighlight(previous, changed);
  }

  zoomBy(factor: number): void {
    this.view.zoomBy(factor);
  }

  showHome(home: GraphHome): void {
    if (this.dead) return;

    this.home = home;
    this.writeFrames();

    const box =
      home.kind === "folder"
        ? this.homeMark()
        : this.laid.points.find((point) => point.id === home.id);

    if (box === null || box === undefined) return;

    this.view.lookAt(box.x, box.y);

    if (home.kind === "node") this.onSelect(home.id);
  }

  dispose(): void {
    if (this.dead) return;

    this.dead = true;
    this.interaction.dispose();
    this.view.stop();
    this.nodes.dispose();
    this.lines.dispose();
    this.frames.dispose();
    this.grid.dispose();
    this.labels.dispose();
    this.view.dispose();
  }

  private setHovered(id: string | null): void {
    if (this.model.hovered === id) return;

    const previous = this.model.active;
    const changed = this.model.affected();
    this.model.hovered = id;
    this.view.renderer.domElement.style.cursor = id === null ? "" : "pointer";
    this.refreshHighlight(previous, changed);
  }

  private refreshHighlight(
    previous: string | null,
    changed: Set<string>,
  ): void {
    const id = this.model.active;

    if (previous === id) return;

    this.model.indexNeighborhood();

    for (const neighbor of this.model.affected()) changed.add(neighbor);

    this.view.invalidate();

    this.nodes.recolor(
      (previous === null) !== (id === null) ? undefined : changed,
    );

    this.nodes.paintScale(changed);

    this.lines.refresh(
      this.appearance.edgeStyle(this.view.worldPerPixel()),
      changed,
    );
  }

  private writeLayout(resetView: boolean): void {
    const { data } = this.model;

    this.laid =
      data.layout === "heat" ? layoutHeat(data.heat) : layoutGraph(data.nodes);

    this.labels.setData(this.laid);
    this.nodes.setData(this.laid.points);
    this.writeLines();
    this.writeFrames();

    if (resetView) this.view.reset();
  }

  private homeMark() {
    return this.home?.kind === "folder"
      ? folderBox(
          this.laid.points,
          this.model.catalog,
          this.home.id,
        )
      : null;
  }

  private writeLines(): void {
    this.view.invalidate();
    const heat = this.model.data.layout === "heat";

    this.lines.setData(
      heat ? [] : this.laid.points,
      heat ? [] : this.model.data.edges,
    );

    this.lines.refresh(this.appearance.edgeStyle(this.view.worldPerPixel()));
  }

  private writeFrames(): void {
    this.view.invalidate();
    this.frames.setData(this.laid.frames, this.homeMark());
    this.frames.sync(this.view.worldPerPixel());
  }

  private render(): void {
    const { camera, root } = this.view;
    this.lines.refresh(this.appearance.edgeStyle(this.view.worldPerPixel()));
    this.frames.sync(this.view.worldPerPixel());
    this.grid.sync(camera, root.clientHeight);

    this.labels.sync({
      model: this.model,
      appearance: this.appearance,
      camera,
      width: root.clientWidth,
      height: root.clientHeight,
    });
  }
}
