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
import { LabelViewport } from "./labels/viewport";
import { GraphInteraction } from "./interaction";
import { GraphViewport } from "./viewport";
import { SceneChanges } from "./changes";
import { folderBox } from "./home";

const EDGE_LABEL_MIN_PIXELS_PER_UNIT = 14;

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
    onReady: () => void,
  ) {
    this.view = new GraphViewport(root, {
      render: () => this.render(),
      resize: () => {
        this.writeLines();
        this.writeFrames();
      },
      ready: onReady,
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
      settle: this.view.invalidate,
    });

    this.view.start();
  }

  setData(data: SceneData): void {
    const previous = this.model.data;

    const same =
      data.layout === previous.layout &&
      data.trace === previous.trace &&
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
      this.writeLines();
    }

    if (changed.heat) this.nodes.recolor();
  }

  setSelected(id: string | null): void {
    if (this.model.selected === id) return;

    const previous = this.model.active;
    const previousSelection = this.model.selected;
    this.model.selected = id;
    this.view.invalidate();

    if (previous === this.model.active) {
      const changed = new Set<string>();

      if (previousSelection !== null) changed.add(previousSelection);

      if (id !== null) changed.add(id);

      this.nodes.recolor(changed);

      return;
    }

    this.refreshHighlight(previous, previousSelection);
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
    this.model.hovered = id;
    this.view.renderer.domElement.style.cursor = id === null ? "" : "pointer";
    this.view.invalidate();
    this.refreshHighlight(previous);
  }

  private refreshHighlight(
    previous: string | null,
    previousSelection: string | null = null,
  ): void {
    const id = this.model.active;

    if (previous === id) return;

    const changed = this.model.affected();

    if (previous !== null) changed.add(previous);

    if (previousSelection !== null) changed.add(previousSelection);

    this.model.indexNeighborhood();

    for (const neighbor of this.model.affected()) changed.add(neighbor);

    this.nodes.recolor(
      (previous === null) !== (id === null) ? undefined : changed,
    );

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

    if (resetView) {
      const points = data.trace === "symbol" ? this.laid.points : undefined;
      const center = points?.find(({ id }) => id === this.model.selected);

      this.view.reset(points, center);
    }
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

    const view = new LabelViewport(
      camera,
      root.clientWidth,
      root.clientHeight,
    );

    const unit = this.view.worldPerPixel();
    const style = this.appearance.edgeStyle(unit);
    this.grid.sync(camera, view.height);

    if (!this.interaction.zooming) {
      this.lines.refresh(style);
      this.frames.sync(unit);
    }

    const active = this.model.active;

    this.labels.sync({
      model: this.model,
      view,
      preview: this.model.hovered === null ? null : this.model.affected(),
      edges:
        active === null ||
        (this.model.hovered === null &&
          unit * EDGE_LABEL_MIN_PIXELS_PER_UNIT > 1)
          ? []
          : this.lines.labelAnchors(
              style,
              new Set([active]),
              view,
            ),
    });
  }
}
