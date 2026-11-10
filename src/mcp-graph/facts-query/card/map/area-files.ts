/** Соседние каталоги и история файлов области. */
import { areaBlameCounts } from "../../../store/index.ts";
import { isTestFile } from "../../shared.ts";
import type { GraphData } from "../../../types.ts";
import { underPrefix } from "../shared/repo.ts";
import { repoFileKey } from "../shared/repo.ts";
import { collectAreaNeighbors } from "./area-neighbors.ts";
import type { AreaCount, AreaRow } from "./model.ts";

export type AreaFileStats = {
  neighbors: Map<string, AreaCount>;
  hotspot: Map<string, AreaCount>;
  seenFiles: Set<string>;
};

function sortedCounts(counts: Map<string, AreaCount>): AreaCount[] {
  return [...counts.values()].sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label),
  );
}

export function collectAreaFiles(
  graph: GraphData,
  area: string,
  stats: AreaFileStats,
): void {
  const { neighbors, hotspot, seenFiles } = stats;
  const commits = areaBlameCounts(graph, area);

  for (const [file, node] of Object.entries(graph.fileMap)) {
    if (!underPrefix(area, file)) continue;

    const fileKey = repoFileKey({ repo: graph.repo, file });

    if (seenFiles.has(fileKey)) continue;

    seenFiles.add(fileKey);

    collectAreaNeighbors(
      graph,
      area,
      node,
      neighbors,
    );

    if (isTestFile(graph, file)) continue;

    const count = commits.get(file) ?? 0;

    if (count > 0)
      hotspot.set(fileKey, { repo: graph.repo, label: file, count });
  }
}

export function areaFileRows(stats: AreaFileStats): {
  neighbors: AreaRow[];
  hotspot: AreaRow[];
} {
  return {
    neighbors: sortedCounts(stats.neighbors).map((row) => ({
      repo: row.repo,
      text: `${row.label}   ${row.count}`,
    })),
    hotspot: sortedCounts(stats.hotspot).map((row) => ({
      repo: row.repo,
      text: `${row.label}   ${row.count} sha`,
    })),
  };
}
