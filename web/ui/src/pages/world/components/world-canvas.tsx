import {
  GraphCanvas,
  GraphCanvasLoading,
} from "@/shared/components/graph-canvas";
import { QueryError } from "@/shared/components/query-error";
import { ScreenEmpty } from "@/shared/components/screen-state";

import type { WorldCanvas } from "../types/page";

export function WorldCanvasView({ canvas }: { canvas: WorldCanvas }) {
  if (canvas.status === "pending") {
    return <GraphCanvasLoading />;
  }

  if (canvas.status === "error") {
    return <QueryError error={canvas.error} onRetry={canvas.onRetry} />;
  }

  if (canvas.status === "empty") {
    return <ScreenEmpty text={canvas.text} />;
  }

  return (
    <GraphCanvas
      layout={canvas.layout}
      nodes={canvas.nodes}
      edges={canvas.edges}
      selected={canvas.selected}
      onSelect={canvas.onSelect}
    />
  );
}
