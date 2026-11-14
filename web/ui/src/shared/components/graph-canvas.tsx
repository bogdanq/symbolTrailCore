import { cn } from "@/shared/utils/cn";
import type { GraphCanvasProps } from "./graph/types";
import { useGraphEngine } from "./graph/use-engine";
import { GraphControls } from "./graph/controls";
import { GraphLegend } from "./graph/legend";

export type {
  CanvasNode,
  CanvasEdge,
  HeatPoint,
  GraphHome,
  GraphCanvasProps,
} from "./graph/types";

export function GraphCanvas(props: GraphCanvasProps) {
  const { rootRef, labelsRef, engineRef } = useGraphEngine(props);

  return (
    <div
      ref={rootRef}
      className={cn(
        "relative h-[50dvh] w-full shrink-0 touch-none select-none",
        "rounded-lg border border-gray-200 bg-gray-50",
        props.className,
      )}
    >
      <div
        ref={labelsRef}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />
      <GraphLegend layout={props.layout} />
      <GraphControls
        home={props.home}
        onHome={(home) => engineRef.current?.showHome(home)}
        onZoom={(factor) => engineRef.current?.zoomBy(factor)}
      />
    </div>
  );
}
