import { Button } from "@base-ui/react/button";
import { useState } from "react";
import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import type { GraphCanvasProps } from "./graph/types";
import { useGraphEngine } from "./graph/use-engine";
import { GraphControls } from "./graph/controls";
import { GraphLegend } from "./graph/legend";
import { GraphRelations } from "./graph/relations";

export type {
  CanvasNode,
  CanvasEdge,
  HeatPoint,
  GraphHome,
  GraphCanvasProps,
} from "./graph/types";

const CANVAS_CLASS =
  "h-[50dvh] w-full shrink-0 rounded-lg border border-gray-200 bg-gray-50";

const OVERLAY_CLASS = "absolute inset-0 z-20 h-full border-0";

export function GraphCanvasLoading({ className }: { className?: string }) {
  return (
    <div
      role="status"
      className={cn(
        CANVAS_CLASS,
        "flex items-center justify-center gap-2 text-[13px] text-gray-500",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="size-4 rounded-full border-2 border-gray-200 border-t-blue-600 motion-safe:animate-spin"
      />
      Загрузка графа…
    </div>
  );
}

function resolveSelection(
  { layout, trace, home, nodes, selected }: GraphCanvasProps,
  pinned: string | null | undefined,
): string | null {
  if (layout === "heat") return selected;

  const candidate = selected ?? pinned;

  const hasNode = (nodeId: string) => nodes.some(({ id }) => id === nodeId);

  if (candidate != null && hasNode(candidate)) return candidate;

  // При первом открытии домашняя вершина служит выделением по умолчанию.
  if (pinned !== null && trace === "symbol" && home?.kind === "node") {
    if (home.id !== candidate && hasNode(home.id)) return home.id;
  }

  return null;
}

export function GraphCanvas(props: GraphCanvasProps) {
  const [pinned, setPinned] = useState<string | null>();
  const isHeat = props.layout === "heat";
  const selected = resolveSelection(props, pinned);

  const { rootRef, labelsRef, engineRef, status } = useGraphEngine({
    ...props,
    selected,
    onSelect: isHeat ? props.onSelect : setPinned,
  });

  return (
    <div
      ref={rootRef}
      className={cn(
        CANVAS_CLASS,
        "relative touch-none select-none",
        props.className,
      )}
    >
      <div
        ref={labelsRef}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />
      {status === "ready" && (
        <>
          <GraphLegend
            layout={props.layout}
            trace={props.trace}
            nodes={props.nodes}
          />
          <GraphControls
            home={props.home}
            onHome={(home) => engineRef.current?.showHome(home)}
            onZoom={(factor) => engineRef.current?.zoomBy(factor)}
          />

          {!isHeat && selected !== null && (
            <SelectionActions
              selected={selected}
              nodes={props.nodes}
              edges={props.edges}
              onOpen={() => props.onSelect(selected)}
              onClear={
                props.selected === null ? () => setPinned(null) : undefined
              }
            />
          )}
        </>
      )}

      {status === "loading" && <GraphCanvasLoading className={OVERLAY_CLASS} />}

      {status === "error" && (
        <div
          role="alert"
          className={cn(
            OVERLAY_CLASS,
            "grid place-items-center text-[13px] text-gray-900",
          )}
        >
          Не удалось запустить граф
        </div>
      )}
    </div>
  );
}

function SelectionActions({
  selected,
  nodes,
  edges,
  onOpen,
  onClear,
}: Pick<GraphCanvasProps, "nodes" | "edges"> & {
  selected: string;
  onOpen: () => void;
  onClear?: () => void;
}) {
  return (
    <div
      className={cn(
        surface.panel,
        "absolute right-3 top-3 z-10 flex gap-1 p-1",
      )}
    >
      <GraphRelations
        key={selected}
        selected={selected}
        nodes={nodes}
        edges={edges}
      />
      <Button
        type="button"
        aria-label="Открыть выбранную вершину"
        className={cn(surface.control, "h-7 border-transparent px-2 py-0")}
        onClick={onOpen}
      >
        Открыть
      </Button>

      {onClear && (
        <Button
          type="button"
          aria-label="Снять выделение"
          className={cn(surface.control, "size-7 border-transparent p-0")}
          onClick={onClear}
        >
          ×
        </Button>
      )}
    </div>
  );
}
