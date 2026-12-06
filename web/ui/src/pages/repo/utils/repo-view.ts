import type { ChainRow } from "@/api/chain/types";
import type { FileSlice } from "@/api/files/types";
import type { HeatRow } from "@/api/heat/types";
import type { HeatPoint } from "@/shared/components/graph-canvas";
import { formatNumber } from "@/shared/utils/format";
import type { RepoView } from "./address";
import { cycleView, heatPoints, mapView } from "./graph";
import type { RepoGraph } from "./graph";

export function canvasGraph(
  view: RepoView,
  repo: string,
  prefix: string,
  files: readonly FileSlice[],
  chain: readonly ChainRow[],
  hideTest: boolean,
): RepoGraph {
  if (view === "cycles") {
    return cycleView(
      repo,
      prefix,
      files,
      hideTest,
    );
  }

  if (view === "heat") {
    return { nodes: [], edges: [] };
  }

  return mapView(
    repo,
    prefix,
    files,
    chain,
    hideTest,
  );
}

export function canvasPoints(
  repo: string,
  prefix: string,
  files: readonly FileSlice[],
  heat: readonly HeatRow[],
  hideTest: boolean,
): HeatPoint[] {
  return heatPoints(
    repo,
    prefix,
    files,
    heat,
    hideTest,
  );
}

export function canvasCount(
  view: RepoView,
  count: number,
  cycles: number,
): string {
  const formatted = formatNumber(count);

  if (view === "cycles") {
    return `циклов ${formatNumber(cycles)} · файлов ${formatted}`;
  }

  if (view === "heat") {
    return `файлов ${formatted}`;
  }

  return `вершин ${formatted} — символы и внешние каталоги`;
}
