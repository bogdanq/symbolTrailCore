import type { FileSlice } from "@/api/files/types";
import type { HeatRow } from "@/api/heat/types";
import type { HeatPoint } from "@/shared/components/graph-canvas";
import { nodeId } from "@/shared/utils/node-id";
import { inPrefix } from "../prefix";

export function heatPoints(
  repo: string,
  prefix: string,
  files: readonly FileSlice[],
  heat: readonly HeatRow[],
  hideTest: boolean,
): HeatPoint[] {
  const byId = new Map<string, HeatRow>();

  for (const row of heat) {
    if (!byId.has(row.id)) {
      byId.set(row.id, row);
    }
  }

  const points: HeatPoint[] = [];

  for (const file of files) {
    if (file.repo !== repo || !inPrefix(file.id, prefix)) {
      continue;
    }

    if (hideTest && file.tag === "test") {
      continue;
    }

    const row = byId.get(file.id);

    points.push({
      id: nodeId(repo, file.id),
      label: file.id,
      lines: row?.lines ?? null,
      shas: row?.shas ?? 0,
      size: row?.size ?? file.size,
    });
  }

  return points;
}
