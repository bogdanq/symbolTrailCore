import { GraphCanvas } from "@/shared/components/graph-canvas";
import { QueryError } from "@/shared/components/query-error";
import { ScreenEmpty, ScreenSkeleton } from "@/shared/components/screen-state";

import type { RepoBody } from "../types/page";

export function RepoCanvasView({ canvas }: { canvas: RepoBody["canvas"] }) {
  if (canvas.status === "error") {
    return <QueryError error={canvas.error} onRetry={canvas.onRetry} />;
  }

  if (canvas.status === "pending") {
    return <ScreenSkeleton />;
  }

  if (canvas.status === "empty") {
    return <ScreenEmpty text="пусто" />;
  }

  return (
    <GraphCanvas
      layout={canvas.layout}
      nodes={canvas.nodes}
      edges={canvas.edges}
      heat={canvas.heat}
      selected={canvas.selected}
      onSelect={canvas.onSelect}
    />
  );
}
